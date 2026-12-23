# Code in the conventions layout

Companion to `conventions.md`. A user resource and authentication with Beanie, end to end. `app/models/soft_delete.py` is in `conventions.md`.

```bash
uv add beanie pyjwt argon2-cffi
uv add --dev import-linter
```

Every folder under `app/` has an empty `__init__.py`.

Add to `pyproject.toml`, and run `uv run lint-imports` in CI and before finishing. It fails when a layer imports from a layer above it.

```toml
[tool.importlinter]
root_package = "app"

[[tool.importlinter.contracts]]
name = "route -> controller -> method -> model"
type = "layers"
layers = ["app.routes", "app.controllers", "app.methods", "app.models"]
```

## Utils

```python
# app/utils/settings.py
from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    mongodb_uri: str
    mongodb_db_name: str
    jwt_secret: str = Field(min_length=32)


@lru_cache
def get_settings() -> Settings:
    return Settings()
```

```python
# app/utils/db.py
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from beanie import init_beanie
from fastapi import FastAPI
from pymongo import AsyncMongoClient

from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.utils.settings import get_settings

DOCUMENTS = [User, RefreshToken]


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    # tz_aware makes stored datetimes comparable with datetime.now(UTC).
    client: AsyncMongoClient[dict[str, object]] = AsyncMongoClient(
        settings.mongodb_uri, serverSelectionTimeoutMS=5000, tz_aware=True
    )
    await init_beanie(database=client[settings.mongodb_db_name], document_models=DOCUMENTS)
    yield
    await client.close()
```

```python
# app/utils/security.py
import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from beanie import PydanticObjectId
from bson.errors import InvalidId
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.utils.settings import get_settings

ACCESS_TTL = timedelta(minutes=15)
REFRESH_TTL = timedelta(days=30)

_hasher = PasswordHasher()
_bearer = HTTPBearer()
# Verified when the email is unknown, so both login failures take similar time.
DUMMY_HASH = _hasher.hash(secrets.token_urlsafe())


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(hashed: str, password: str) -> bool:
    try:
        return _hasher.verify(hashed, password)
    except VerifyMismatchError:
        return False


def new_refresh_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_access_token(user_id: PydanticObjectId) -> str:
    now = datetime.now(UTC)
    claims = {"sub": str(user_id), "iat": now, "exp": now + ACCESS_TTL}
    return jwt.encode(claims, get_settings().jwt_secret, algorithm="HS256")


def current_user_id(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(_bearer)],
) -> PydanticObjectId:
    try:
        payload = jwt.decode(
            credentials.credentials,
            get_settings().jwt_secret,
            algorithms=["HS256"],
            options={"require": ["exp", "sub"]},
        )
        return PydanticObjectId(payload["sub"])
    except (jwt.InvalidTokenError, InvalidId) as err:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token") from err


CurrentUserId = Annotated[PydanticObjectId, Depends(current_user_id)]
```

```python
# app/utils/errors.py
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException


async def http_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, HTTPException)  # noqa: S101
    body = {"code": HTTPStatus(exc.status_code).name, "message": str(exc.detail)}
    return JSONResponse({"error": body}, exc.status_code, headers=exc.headers)


async def validation_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)  # noqa: S101
    # Field and message only. The submitted values are not echoed back.
    details = [
        {"field": ".".join(str(part) for part in error["loc"]), "message": error["msg"]}
        for error in exc.errors()
    ]
    body = {"code": "VALIDATION_FAILED", "message": "Invalid request", "details": details}
    return JSONResponse({"error": body}, 422)


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(HTTPException, http_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
```

## Models

```python
# app/models/user.py
from typing import ClassVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field
from pymongo import ASCENDING, IndexModel

from app.models.soft_delete import SoftDeleteDocument


class User(SoftDeleteDocument):
    name: str = ""
    email: EmailStr
    password_hash: str | None = None

    class Settings:
        name = "users"
        indexes: ClassVar = [
            # Unique among active documents only, so a deleted email can be used again.
            IndexModel(
                [("email", ASCENDING)], unique=True, partialFilterExpression={"deleted": False}
            ),
            # Queries filter on deleted_at, so they cannot use the partial index above.
            IndexModel([("email", ASCENDING), ("deleted_at", ASCENDING)]),
        ]


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    email: EmailStr


class UserOut(BaseModel):
    id: str
    name: str
    email: EmailStr
```

```python
# app/models/refresh_token.py
from datetime import datetime
from typing import ClassVar

from beanie import Document, PydanticObjectId
from pymongo import IndexModel


class RefreshToken(Document):
    """Not business data, so revoked and expired tokens are removed for good."""

    token_hash: str
    user_id: PydanticObjectId
    family_id: str
    expires_at: datetime
    used: bool = False

    class Settings:
        name = "refresh_tokens"
        indexes: ClassVar = [
            IndexModel("token_hash", unique=True),
            IndexModel("family_id"),
            IndexModel("expires_at", expireAfterSeconds=0),
        ]
```

```python
# app/models/auth.py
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

## Methods

Business logic and data access. They return a result or `None`.

```python
# app/methods/user.py
from beanie import PydanticObjectId
from pymongo.errors import DuplicateKeyError

from app.models.user import User, UserCreate


async def create_user(data: UserCreate) -> User | None:
    user = User(id=PydanticObjectId(), name=data.name, email=data.email.lower())
    try:
        await user.insert()
    except DuplicateKeyError:
        return None
    return user


async def get_user(user_id: PydanticObjectId) -> User | None:
    return await User.get(user_id)
```

```python
# app/methods/auth.py
import asyncio
from datetime import UTC, datetime
from typing import cast
from uuid import uuid4

from beanie import PydanticObjectId, UpdateResponse
from pymongo.errors import DuplicateKeyError

from app.models.auth import TokenPair
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.utils import security


async def register(email: str, password: str) -> TokenPair | None:
    password_hash = await asyncio.to_thread(security.hash_password, password)
    user_id = PydanticObjectId()
    try:
        await User(id=user_id, email=email.lower(), password_hash=password_hash).insert()
    except DuplicateKeyError:
        return None
    return await _issue(user_id, str(uuid4()))


async def login(email: str, password: str) -> TokenPair | None:
    user = await User.find_one({"email": email.lower()})
    hashed = user.password_hash if user and user.password_hash else security.DUMMY_HASH
    matches = await asyncio.to_thread(security.verify_password, hashed, password)
    if user is None or user.id is None or not matches:
        return None
    return await _issue(user.id, str(uuid4()))


async def refresh(token: str) -> TokenPair | None:
    record = await _use(token)
    if record is None:
        return None
    if record.used:
        # A used token came back, so someone else may hold a copy.
        await _revoke(record.family_id)
        return None
    if record.expires_at < datetime.now(UTC):
        return None
    return await _issue(record.user_id, record.family_id)


async def logout(token: str) -> None:
    record = await _use(token)
    if record:
        await _revoke(record.family_id)


async def _use(token: str) -> RefreshToken | None:
    """Mark the token used and return it as it was before, in one atomic step."""
    query = RefreshToken.find_one({"token_hash": security.hash_token(token)})
    before = await query.update(
        {"$set": {"used": True}}, response_type=UpdateResponse.OLD_DOCUMENT
    )
    # Beanie's annotation does not follow response_type.
    return cast("RefreshToken | None", before)


async def _revoke(family_id: str) -> None:
    await RefreshToken.find({"family_id": family_id}).delete()


async def _issue(user_id: PydanticObjectId, family_id: str) -> TokenPair:
    refresh_token = security.new_refresh_token()
    await RefreshToken(
        token_hash=security.hash_token(refresh_token),
        user_id=user_id,
        family_id=family_id,
        expires_at=datetime.now(UTC) + security.REFRESH_TTL,
    ).insert()
    access_token = security.create_access_token(user_id)
    return TokenPair(access_token=access_token, refresh_token=refresh_token)
```

## Controllers

```python
# app/controllers/user.py
from beanie import PydanticObjectId
from fastapi import HTTPException, status

from app.methods import user as user_methods
from app.models.user import User, UserCreate, UserOut


def _to_out(user: User) -> UserOut:
    return UserOut(id=str(user.id), name=user.name, email=user.email)


async def create_user(data: UserCreate) -> UserOut:
    user = await user_methods.create_user(data)
    if user is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Email already registered")
    return _to_out(user)


async def get_user(user_id: PydanticObjectId, current_user_id: PydanticObjectId) -> UserOut:
    # A user may read only their own record.
    user = await user_methods.get_user(user_id) if user_id == current_user_id else None
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    return _to_out(user)
```

```python
# app/controllers/auth.py
from fastapi import HTTPException, status

from app.methods import auth as auth_methods
from app.models.auth import LoginIn, RefreshIn, RegisterIn, TokenPair


async def register(data: RegisterIn) -> TokenPair:
    tokens = await auth_methods.register(data.email, data.password.get_secret_value())
    if tokens is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Email already registered")
    return tokens


async def login(data: LoginIn) -> TokenPair:
    tokens = await auth_methods.login(data.email, data.password.get_secret_value())
    if tokens is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong email or password")
    return tokens


async def refresh(data: RefreshIn) -> TokenPair:
    tokens = await auth_methods.refresh(data.refresh_token)
    if tokens is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in again")
    return tokens


async def logout(data: RefreshIn) -> None:
    await auth_methods.logout(data.refresh_token)
```

## Routes and app

```python
# app/routes/user.py
from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, status

from app.controllers import user as user_controller
from app.models.user import UserCreate, UserOut
from app.utils.security import CurrentUserId, current_user_id

router = APIRouter(prefix="/users", tags=["users"], dependencies=[Depends(current_user_id)])


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_user(data: UserCreate) -> UserOut:
    return await user_controller.create_user(data)


@router.get("/{user_id}")
async def get_user(user_id: PydanticObjectId, current: CurrentUserId) -> UserOut:
    return await user_controller.get_user(user_id, current)
```

```python
# app/routes/auth.py
from fastapi import APIRouter, status

from app.controllers import auth as auth_controller
from app.models.auth import LoginIn, RefreshIn, RegisterIn, TokenPair

# Rate-limit register and login at the proxy or with a library such as slowapi.
router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(data: RegisterIn) -> TokenPair:
    return await auth_controller.register(data)


@router.post("/login")
async def login(data: LoginIn) -> TokenPair:
    return await auth_controller.login(data)


@router.post("/refresh")
async def refresh(data: RefreshIn) -> TokenPair:
    return await auth_controller.refresh(data)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(data: RefreshIn) -> None:
    await auth_controller.logout(data)
```

```python
# app/main.py
from fastapi import FastAPI

from app.routes import auth, user
from app.utils.db import lifespan
from app.utils.errors import register_error_handlers


def create_app() -> FastAPI:
    app = FastAPI(title="API", lifespan=lifespan)
    register_error_handlers(app)
    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(user.router, prefix="/api/v1")

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
```

## Tests

These cover routes and controllers by replacing methods, so they need no database. `ASGITransport` does not run `lifespan`. Test the methods themselves against the user's `_test` database.

```python
# tests/test_user.py
from collections.abc import AsyncIterator
from types import SimpleNamespace
from typing import Any

import pytest
from beanie import PydanticObjectId
from httpx import ASGITransport, AsyncClient

from app.main import create_app
from app.methods import user as user_methods
from app.utils.security import create_access_token
from app.utils.settings import get_settings

USER_ID = PydanticObjectId()
BODY = {"name": "Ada", "email": "ada@example.com"}


@pytest.fixture(autouse=True)
def settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MONGODB_URI", "mongodb://unused.invalid")
    monkeypatch.setenv("MONGODB_DB_NAME", "unused_test")
    monkeypatch.setenv("JWT_SECRET", "test-secret-that-is-at-least-32-bytes")
    get_settings.cache_clear()


@pytest.fixture
async def client() -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=create_app())
    async with AsyncClient(transport=transport, base_url="http://test/api/v1") as ac:
        yield ac


def auth_header() -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(USER_ID)}"}


def returns(value: Any) -> Any:
    async def fake(*_: Any) -> Any:
        return value

    return fake


async def test_user_routes_need_a_token(client: AsyncClient) -> None:
    response = await client.post("/users", json=BODY)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"


async def test_create_user(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    user = SimpleNamespace(id=USER_ID, **BODY)
    monkeypatch.setattr(user_methods, "create_user", returns(user))

    response = await client.post("/users", json=BODY, headers=auth_header())

    assert response.status_code == 201
    assert response.json() == {"id": str(USER_ID), **BODY}


async def test_taken_email_conflicts(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(user_methods, "create_user", returns(None))

    response = await client.post("/users", json=BODY, headers=auth_header())

    assert response.status_code == 409


async def test_other_users_are_hidden(client: AsyncClient) -> None:
    response = await client.get(f"/users/{PydanticObjectId()}", headers=auth_header())

    assert response.status_code == 404


async def test_short_password_is_rejected(client: AsyncClient) -> None:
    body = {"email": "ada@example.com", "password": "short"}
    response = await client.post("/auth/register", json=body)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_FAILED"
```
