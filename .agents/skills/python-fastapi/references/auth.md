# Signup, login and refresh tokens

Use a maintained auth provider instead when the project allows it. If it does not, this is the minimum.

- Passwords hashed with Argon2id, at least 15 characters (password-only login).
- Access token: JWT, 15 minutes. Verified by `make_current_user_id` (`references/best-practices.md`).
- Refresh token: random, single use, only its hash is stored. Reusing one revokes every token from that login.
- Rate-limit `register` and `login` at the proxy or with a library such as `slowapi`. This example does not.

```bash
uv add pyjwt argon2-cffi
```

```python
# app/auth/schemas.py
from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr


class RegisterIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: SecretStr = Field(min_length=15, max_length=128)


class LoginIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: SecretStr = Field(max_length=128)


class RefreshIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    refresh_token: str = Field(max_length=200)


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
```

```python
# app/auth/service.py
import asyncio
import hashlib
import secrets
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Protocol
from uuid import uuid4

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.auth.schemas import TokenPair
from app.core.errors import AppError

ACCESS_TTL = timedelta(minutes=15)
REFRESH_TTL = timedelta(days=30)


@dataclass(frozen=True)
class AuthUser:
    id: str
    email: str
    password_hash: str


@dataclass(frozen=True)
class RefreshRecord:
    user_id: str
    family_id: str
    expires_at: datetime
    used: bool = False


class AuthStore(Protocol):
    async def create_user(self, email: str, password_hash: str) -> AuthUser | None:
        """Return None when the email is taken. Back it with a unique index."""

    async def find_user(self, email: str) -> AuthUser | None: ...

    async def save_refresh(self, token_hash: str, record: RefreshRecord) -> None: ...

    async def use_refresh(self, token_hash: str) -> RefreshRecord | None:
        """Mark the token used and return it as it was before, in one atomic step."""

    async def revoke_family(self, family_id: str) -> None: ...


class MemoryAuthStore:
    """Replace with your database. In memory, everything is lost on restart."""

    def __init__(self) -> None:
        self._users: dict[str, AuthUser] = {}
        self._tokens: dict[str, RefreshRecord] = {}

    async def create_user(self, email: str, password_hash: str) -> AuthUser | None:
        if email in self._users:
            return None
        user = AuthUser(str(uuid4()), email, password_hash)
        self._users[email] = user
        return user

    async def find_user(self, email: str) -> AuthUser | None:
        return self._users.get(email)

    async def save_refresh(self, token_hash: str, record: RefreshRecord) -> None:
        self._tokens[token_hash] = record

    async def use_refresh(self, token_hash: str) -> RefreshRecord | None:
        record = self._tokens.get(token_hash)
        if record:
            self._tokens[token_hash] = replace(record, used=True)
        return record

    async def revoke_family(self, family_id: str) -> None:
        self._tokens = {k: v for k, v in self._tokens.items() if v.family_id != family_id}


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _invalid_refresh() -> AppError:
    return AppError(401, "REFRESH_INVALID", "Sign in again")


class AuthService:
    def __init__(self, store: AuthStore, secret: str) -> None:
        self._store = store
        self._secret = secret
        self._hasher = PasswordHasher()
        # Verified when the email is unknown, so both failures take similar time.
        self._dummy_hash = self._hasher.hash(secrets.token_urlsafe())

    async def register(self, email: str, password: str) -> TokenPair:
        password_hash = await asyncio.to_thread(self._hasher.hash, password)
        user = await self._store.create_user(email.lower(), password_hash)
        if user is None:
            raise AppError(409, "CONFLICT", "Email already registered")
        return await self._issue(user.id, str(uuid4()))

    async def login(self, email: str, password: str) -> TokenPair:
        user = await self._store.find_user(email.lower())
        hashed = user.password_hash if user else self._dummy_hash
        matches = await asyncio.to_thread(self._matches, hashed, password)
        if user is None or not matches:
            raise AppError(401, "INVALID_CREDENTIALS", "Wrong email or password")
        return await self._issue(user.id, str(uuid4()))

    async def refresh(self, token: str) -> TokenPair:
        record = await self._store.use_refresh(_digest(token))
        if record is None:
            raise _invalid_refresh()
        if record.used:
            # A used token came back, so someone else may hold a copy.
            await self._store.revoke_family(record.family_id)
            raise _invalid_refresh()
        if record.expires_at < datetime.now(UTC):
            raise _invalid_refresh()
        return await self._issue(record.user_id, record.family_id)

    async def logout(self, token: str) -> None:
        record = await self._store.use_refresh(_digest(token))
        if record:
            await self._store.revoke_family(record.family_id)

    def _matches(self, hashed: str, password: str) -> bool:
        try:
            return self._hasher.verify(hashed, password)
        except VerifyMismatchError:
            return False

    async def _issue(self, user_id: str, family_id: str) -> TokenPair:
        now = datetime.now(UTC)
        refresh_token = secrets.token_urlsafe(32)
        record = RefreshRecord(user_id, family_id, now + REFRESH_TTL)
        await self._store.save_refresh(_digest(refresh_token), record)
        access_token = jwt.encode(
            {"sub": user_id, "iat": now, "exp": now + ACCESS_TTL}, self._secret, algorithm="HS256"
        )
        return TokenPair(access_token=access_token, refresh_token=refresh_token)
```

```python
# app/auth/router.py
from typing import Annotated

from fastapi import APIRouter, Depends, Request, status

from app.auth.schemas import LoginIn, RefreshIn, RegisterIn, TokenPair
from app.auth.service import AuthService
from app.core.responses import Success

router = APIRouter(prefix="/auth", tags=["auth"])


def get_auth_service(request: Request) -> AuthService:
    service: AuthService = request.app.state.auth_service
    return service


Service = Annotated[AuthService, Depends(get_auth_service)]


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(data: RegisterIn, service: Service) -> Success[TokenPair]:
    return Success(data=await service.register(data.email, data.password.get_secret_value()))


@router.post("/login")
async def login(data: LoginIn, service: Service) -> Success[TokenPair]:
    return Success(data=await service.login(data.email, data.password.get_secret_value()))


@router.post("/refresh")
async def refresh(data: RefreshIn, service: Service) -> Success[TokenPair]:
    return Success(data=await service.refresh(data.refresh_token))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(data: RefreshIn, service: Service) -> None:
    await service.logout(data.refresh_token)
```

## Wiring

Add `"app.auth"` to the import-linter `containers` in `pyproject.toml`.

Add `jwt_secret: str = Field(min_length=32)` to `Settings` and a placeholder to `.env.example`. In `main.py`:

```python
# inside lifespan
app.state.auth_service = AuthService(MemoryAuthStore(), get_settings().jwt_secret)

# inside create_app
app.include_router(auth_router, prefix="/api/v1")
```

Protect a route with `Depends(make_current_user_id(secret))`, and check ownership of the record in the service.

## Tests

```python
# tests/test_auth.py
from collections.abc import AsyncIterator
from typing import Annotated

import pytest
from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient

from app.auth.router import router
from app.auth.service import AuthService, MemoryAuthStore
from app.core.errors import register_error_handlers
from app.core.security import make_current_user_id

SECRET = "test-secret-that-is-at-least-32-bytes"
ACCOUNT = {"email": "ada@example.com", "password": "correct horse battery"}


def build_app() -> FastAPI:
    app = FastAPI()
    register_error_handlers(app)
    app.state.auth_service = AuthService(MemoryAuthStore(), SECRET)
    app.include_router(router)
    current_user_id = make_current_user_id(SECRET)

    @app.get("/me")
    async def me(user_id: Annotated[str, Depends(current_user_id)]) -> dict[str, str]:
        return {"id": user_id}

    return app


@pytest.fixture
async def client() -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=build_app())
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.fixture
async def tokens(client: AsyncClient) -> dict[str, str]:
    response = await client.post("/auth/register", json=ACCOUNT)
    assert response.status_code == 201
    return dict(response.json()["data"])


async def test_protected_route(client: AsyncClient, tokens: dict[str, str]) -> None:
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    assert (await client.get("/me", headers=headers)).status_code == 200
    anonymous = await client.get("/me")
    assert anonymous.status_code == 401
    assert anonymous.json()["error"]["code"] == "UNAUTHORIZED"


async def test_rejects_short_password_and_taken_email(
    client: AsyncClient, tokens: dict[str, str]
) -> None:
    short = {"email": "b@example.com", "password": "short"}

    assert (await client.post("/auth/register", json=short)).status_code == 422
    assert (await client.post("/auth/register", json=ACCOUNT)).status_code == 409


async def test_login_failures_look_the_same(client: AsyncClient, tokens: dict[str, str]) -> None:
    wrong = await client.post("/auth/login", json={**ACCOUNT, "password": "nope"})
    unknown = await client.post("/auth/login", json={**ACCOUNT, "email": "x@example.com"})

    assert wrong.status_code == unknown.status_code == 401
    # Everything but the request id matches.
    assert wrong.json()["error"]["message"] == unknown.json()["error"]["message"]


async def test_reuse_revokes_the_login(client: AsyncClient, tokens: dict[str, str]) -> None:
    old = {"refresh_token": tokens["refresh_token"]}
    rotated = await client.post("/auth/refresh", json=old)
    assert rotated.status_code == 200

    assert (await client.post("/auth/refresh", json=old)).status_code == 401
    newer = {"refresh_token": rotated.json()["data"]["refresh_token"]}
    assert (await client.post("/auth/refresh", json=newer)).status_code == 401


async def test_logout_ends_the_login(client: AsyncClient, tokens: dict[str, str]) -> None:
    body = {"refresh_token": tokens["refresh_token"]}

    assert (await client.post("/auth/logout", json=body)).status_code == 204
    assert (await client.post("/auth/refresh", json=body)).status_code == 401
```
