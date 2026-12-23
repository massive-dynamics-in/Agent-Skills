# Signup, login and refresh tokens

Use a maintained auth provider instead when the project allows it. If it does not, this is the minimum.

- Passwords hashed with Argon2id, at least 15 characters (password-only login).
- Access token: JWT, 15 minutes. Verified by `current_user_id` (`references/project-structure.md`).
- Refresh token: random, single use, only its hash is stored. Reusing one revokes every token from that login.
- Mobile apps and servers get both tokens in the body, and send the refresh token back in the body.
- A browser app sends `x-auth-transport: cookie`. The refresh token then travels only in an `HttpOnly`, `SameSite=Strict` cookie, and the access token stays in the app's memory. Never put either in `localStorage`.
- `register` and `login` each allow 10 attempts in 15 minutes per address, then answer 429 with `Retry-After`.

```bash
uv add pyjwt argon2-cffi limits
```

The cookie is `SameSite=Strict`, so the web app and the API must be on the same site: one origin behind a proxy (the Vite dev proxy does this), or subdomains of one domain. It is `Secure`; if a browser drops it on plain `http://localhost` (Safari does), set `COOKIE_SECURE=false` in that `.env` only.

```python
# app/core/rate_limit.py
import math
import time

from fastapi import HTTPException, Request, status
from limits import RateLimitItemPerMinute
from limits.aio.storage import MemoryStorage
from limits.aio.strategies import MovingWindowRateLimiter


class RateLimit:
    """Dependency: this many attempts per client address and path in a window of minutes."""

    def __init__(self, attempts: int, minutes: int) -> None:
        self._limit = RateLimitItemPerMinute(attempts, minutes)
        # One count per process. With several instances, use `limits.aio.storage.RedisStorage`.
        self._limiter = MovingWindowRateLimiter(MemoryStorage())

    async def __call__(self, request: Request) -> None:
        key = (request.url.path, request.client.host if request.client else "unknown")
        if await self._limiter.hit(self._limit, *key):
            return
        window = await self._limiter.get_window_stats(self._limit, *key)
        retry_after = str(max(1, math.ceil(window.reset_time - time.time())))
        headers = {"retry-after": retry_after}
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many requests", headers)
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

    refresh_token: str | None = Field(default=None, max_length=200)


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str | None = None  # left out when it travels in the cookie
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

from fastapi import APIRouter, Cookie, Depends, Header, Request, Response, status

from app.auth.schemas import LoginIn, RefreshIn, RegisterIn, TokenPair
from app.auth.service import REFRESH_TTL, AuthService
from app.core.config import Settings, get_settings
from app.core.rate_limit import RateLimit
from app.core.responses import Success

router = APIRouter(prefix="/auth", tags=["auth"])
sign_in_limit = RateLimit(attempts=10, minutes=15)
COOKIE = "refresh_token"


class Transport:
    """Where the refresh token travels: a cookie for browsers, the body for everything else."""

    def __init__(
        self,
        request: Request,
        response: Response,
        settings: Annotated[Settings, Depends(get_settings)],
        x_auth_transport: Annotated[str | None, Header()] = None,
        refresh_token: Annotated[str | None, Cookie()] = None,
    ) -> None:
        # The cookie counts only with this header, which another site cannot send.
        self._browser = x_auth_transport == "cookie"
        self._cookie = refresh_token
        self._response = response
        self._path = request.url.path.rsplit("/", 1)[0]  # the auth routes and nowhere else
        self._secure = settings.cookie_secure

    def received(self, data: RefreshIn | None) -> str:
        token = self._cookie if self._browser else data.refresh_token if data else None
        return token or ""  # an empty token matches nothing

    def send(self, tokens: TokenPair) -> Success[TokenPair]:
        self._response.headers["cache-control"] = "no-store"
        if self._browser and tokens.refresh_token:
            self._response.set_cookie(
                COOKIE,
                tokens.refresh_token,
                max_age=int(REFRESH_TTL.total_seconds()),
                path=self._path,
                secure=self._secure,
                httponly=True,
                samesite="strict",
            )
            tokens = tokens.model_copy(update={"refresh_token": None})
        return Success(data=tokens)

    def clear(self) -> None:
        if self._browser:
            self._response.delete_cookie(
                COOKIE, path=self._path, secure=self._secure, httponly=True, samesite="strict"
            )


def get_auth_service(request: Request) -> AuthService:
    service: AuthService = request.app.state.auth_service
    return service


Service = Annotated[AuthService, Depends(get_auth_service)]
Tokens = Annotated[Transport, Depends()]


@router.post(
    "/register",
    status_code=status.HTTP_201_CREATED,
    response_model_exclude_none=True,
    dependencies=[Depends(sign_in_limit)],
)
async def register(data: RegisterIn, service: Service, tokens: Tokens) -> Success[TokenPair]:
    return tokens.send(await service.register(data.email, data.password.get_secret_value()))


@router.post("/login", response_model_exclude_none=True, dependencies=[Depends(sign_in_limit)])
async def login(data: LoginIn, service: Service, tokens: Tokens) -> Success[TokenPair]:
    return tokens.send(await service.login(data.email, data.password.get_secret_value()))


@router.post("/refresh", response_model_exclude_none=True)
async def refresh(
    service: Service, tokens: Tokens, data: RefreshIn | None = None
) -> Success[TokenPair]:
    return tokens.send(await service.refresh(tokens.received(data)))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(service: Service, tokens: Tokens, data: RefreshIn | None = None) -> None:
    await service.logout(tokens.received(data))
    tokens.clear()
```

## Wiring

Add `"app.auth"` to the import-linter `containers` in `pyproject.toml`. `jwt_secret` is already in `Settings`. In `main.py`:

```python
# inside lifespan
app.state.auth_service = AuthService(MemoryAuthStore(), get_settings().jwt_secret)

# inside create_app
app.include_router(auth_router, prefix="/api/v1")
```

Protect a router with `dependencies=[Depends(current_user_id)]`, and check ownership of the record in the service.

The limit counts by client address. Behind a proxy, or a web server that calls the API for its users (Next.js), run uvicorn with `--forwarded-allow-ips` set to its address, or everyone shares one count.

## Tests

```python
# tests/test_auth.py
from collections.abc import AsyncIterator
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.auth.router import router, sign_in_limit
from app.auth.service import AuthService, MemoryAuthStore
from app.core.config import Settings, get_settings
from app.core.errors import register_error_handlers
from app.core.security import CurrentUserId

SECRET = "test-secret-that-is-at-least-32-bytes"
ACCOUNT = {"email": "ada@example.com", "password": "correct horse battery"}


def build_app() -> FastAPI:
    app = FastAPI()
    register_error_handlers(app)
    app.state.auth_service = AuthService(MemoryAuthStore(), SECRET)
    app.include_router(router)
    app.dependency_overrides[get_settings] = lambda: Settings(jwt_secret=SECRET)
    app.dependency_overrides[sign_in_limit] = lambda: None  # tested on its own below

    @app.get("/me")
    async def me(user_id: CurrentUserId) -> dict[str, str]:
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


async def test_browser_token_stays_in_a_cookie(
    client: AsyncClient, tokens: dict[str, str]
) -> None:
    browser = {"x-auth-transport": "cookie"}
    response = await client.post("/auth/login", json=ACCOUNT, headers=browser)
    header = response.headers["set-cookie"]

    assert "HttpOnly" in header and "Path=/auth" in header and "SameSite=strict" in header
    assert "refresh_token" not in response.json()["data"]

    cookie = {"cookie": header.split(";")[0]}
    forged = await client.post("/auth/refresh", headers=cookie)  # what another site can send
    assert forged.status_code == 401
    assert (await client.post("/auth/refresh", headers={**cookie, **browser})).status_code == 200


async def test_sign_in_attempts_are_limited() -> None:
    app = build_app()
    del app.dependency_overrides[sign_in_limit]
    # An address of its own, so no other test's attempts are counted here.
    transport = ASGITransport(app=app, client=("203.0.113.9", 1234))
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        responses = [await ac.post("/auth/login", json=ACCOUNT) for _ in range(11)]

    assert [response.status_code for response in responses] == [401] * 10 + [429]
    assert int(responses[-1].headers["retry-after"]) > 0
```
