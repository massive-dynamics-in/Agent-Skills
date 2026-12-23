# Code in the conventions layout

Companion to `conventions.md`. Users, authentication and a paginated, soft-deletable order list with Beanie, end to end. `app/models/soft_delete.py` is in `conventions.md`.

```bash
uv add beanie pyjwt argon2-cffi limits
uv add --dev import-linter
```

Every folder under `app/` has an empty `__init__.py`.

A browser app sends `x-auth-transport: cookie` to the auth routes. The refresh token then travels only in an `HttpOnly`, `SameSite=Strict` cookie, so the web app and the API must be on the same site. Mobile apps send and receive it in the body.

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
    cookie_secure: bool = True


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

from app.models.order import Order
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.utils.settings import get_settings

DOCUMENTS = [User, RefreshToken, Order]


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    # tz_aware makes stored datetimes comparable with datetime.now(UTC).
    client: AsyncMongoClient[dict[str, object]] = AsyncMongoClient(
        settings.mongodb_uri, serverSelectionTimeoutMS=5000, tz_aware=True
    )
    await init_beanie(database=client[settings.mongodb_db_name], document_models=DOCUMENTS)
    app.state.readiness_checks["mongodb"] = lambda: client.admin.command("ping")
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
import logging
import re
from http import HTTPStatus
from typing import Any, Literal
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException

logger = logging.getLogger(__name__)
REQUEST_ID = re.compile(r"[\w-]{1,128}")


class ErrorDetail(BaseModel):
    field: str
    message: str


class ErrorBody(BaseModel):
    code: str
    message: str
    details: list[ErrorDetail] = []
    request_id: str


class ErrorOut(BaseModel):
    success: Literal[False] = False
    error: ErrorBody


def error_responses(*codes: int) -> dict[int | str, dict[str, Any]]:
    """For `responses=`, so OpenAPI shows the shape that is really sent."""
    return {code: {"model": ErrorOut} for code in codes}


def error_response(
    request: Request,
    status: int,
    code: str,
    message: str,
    details: list[dict[str, str]] | None = None,
    headers: dict[str, str] | None = None,
    exc: Exception | None = None,
) -> JSONResponse:
    sent = request.headers.get("x-request-id", "")
    request_id = sent if REQUEST_ID.fullmatch(sent) else str(uuid4())
    # The same id goes to the log, so a reported error can be found there.
    logger.log(
        logging.ERROR if status >= 500 else logging.WARNING,
        "%s %s -> %s %s request_id=%s",
        request.method,
        request.url.path,
        status,
        code,
        request_id,
        exc_info=exc,
    )
    error = {"code": code, "message": message, "details": details or [], "request_id": request_id}
    headers = {**(headers or {}), "x-request-id": request_id}
    return JSONResponse({"success": False, "error": error}, status, headers=headers)


async def http_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, HTTPException)  # noqa: S101
    headers = dict(exc.headers) if exc.headers else None
    code = HTTPStatus(exc.status_code).name
    return error_response(request, exc.status_code, code, str(exc.detail), headers=headers)


async def validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)  # noqa: S101
    # Field and message only. The submitted values are not echoed back.
    details = [
        {"field": ".".join(str(part) for part in error["loc"][1:]), "message": error["msg"]}
        for error in exc.errors()
    ]
    return error_response(request, 422, "VALIDATION_FAILED", "Invalid request", details)


async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    # The traceback goes to the log. The client gets no internals.
    message = "Something went wrong"
    return error_response(request, 500, "INTERNAL_SERVER_ERROR", message, exc=exc)


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(HTTPException, http_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.add_exception_handler(Exception, unhandled_error_handler)
```

```python
# app/utils/cookies.py
from typing import Annotated

from fastapi import Cookie, Depends, Header, Request, Response

from app.models.auth import RefreshIn, TokenPair
from app.utils.responses import Success
from app.utils.security import REFRESH_TTL
from app.utils.settings import Settings, get_settings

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


Tokens = Annotated[Transport, Depends()]
```

```python
# app/utils/rate_limit.py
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
# app/utils/readiness.py
import asyncio
import logging
from collections.abc import Awaitable, Callable

logger = logging.getLogger(__name__)

Check = Callable[[], Awaitable[object]]


async def failed_checks(checks: dict[str, Check], seconds: float = 2) -> list[str]:
    """Names of the dependencies that cannot be reached."""

    async def reachable(name: str, check: Check) -> bool:
        try:
            await asyncio.wait_for(check(), seconds)
        except Exception:
            logger.warning("Readiness check failed: %s", name, exc_info=True)
            return False
        return True

    results = await asyncio.gather(*(reachable(name, check) for name, check in checks.items()))
    return [name for name, ok in zip(checks, results, strict=True) if not ok]
```

```python
# app/utils/responses.py
from typing import Any, Literal

from pydantic import BaseModel, Field


class Success[T](BaseModel):
    success: Literal[True] = True
    data: T
    meta: dict[str, Any] = Field(default_factory=dict)


class PageMeta(BaseModel):
    page: int
    limit: int
    total: int


class Page[T](BaseModel):
    success: Literal[True] = True
    data: list[T]
    meta: PageMeta
```

```python
# app/utils/pagination.py
from typing import Annotated

from fastapi import Query
from pydantic import BaseModel, Field


class PageParams(BaseModel):
    page: int = Field(default=1, ge=1)
    limit: int = Field(default=20, ge=1, le=100)

    @property
    def skip(self) -> int:
        return (self.page - 1) * self.limit


Pagination = Annotated[PageParams, Query()]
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
# app/models/order.py
from typing import ClassVar

from beanie import PydanticObjectId
from pydantic import BaseModel, ConfigDict, Field
from pymongo import ASCENDING, DESCENDING, IndexModel

from app.models.soft_delete import SoftDeleteDocument


class Order(SoftDeleteDocument):
    owner_id: PydanticObjectId
    title: str

    class Settings:
        name = "orders"
        indexes: ClassVar = [
            # The list query: one owner's active orders, newest first.
            IndexModel([("owner_id", ASCENDING), ("deleted_at", ASCENDING), ("_id", DESCENDING)])
        ]


class OrderCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=200)


class OrderOut(BaseModel):
    id: str
    title: str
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

    refresh_token: str | None = Field(default=None, max_length=200)


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str | None = None  # left out when it travels in the cookie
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
# app/methods/order.py
from beanie import PydanticObjectId

from app.models.order import Order, OrderCreate


async def create_order(data: OrderCreate, owner_id: PydanticObjectId) -> Order:
    order = Order(title=data.title, owner_id=owner_id)
    await order.insert()
    return order


async def list_orders(owner_id: PydanticObjectId, skip: int, limit: int) -> tuple[list[Order], int]:
    owned = {"owner_id": owner_id}
    orders = await Order.find(owned).sort("-_id").skip(skip).limit(limit).to_list()
    return orders, await Order.find(owned).count()


async def delete_order(order_id: PydanticObjectId, owner_id: PydanticObjectId) -> bool:
    """Soft delete. False when this owner has no active order with the id."""
    criteria = {"_id": order_id, "owner_id": owner_id}
    return await Order.delete_where(criteria, deleted_by=owner_id) == 1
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
    before = await query.update({"$set": {"used": True}}, response_type=UpdateResponse.OLD_DOCUMENT)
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
# app/controllers/order.py
from beanie import PydanticObjectId
from fastapi import HTTPException, status

from app.methods import order as order_methods
from app.models.order import Order, OrderCreate, OrderOut
from app.utils.pagination import PageParams
from app.utils.responses import Page, PageMeta


def _to_out(order: Order) -> OrderOut:
    return OrderOut(id=str(order.id), title=order.title)


async def create_order(data: OrderCreate, owner_id: PydanticObjectId) -> OrderOut:
    return _to_out(await order_methods.create_order(data, owner_id))


async def list_orders(params: PageParams, owner_id: PydanticObjectId) -> Page[OrderOut]:
    orders, total = await order_methods.list_orders(owner_id, params.skip, params.limit)
    meta = PageMeta(page=params.page, limit=params.limit, total=total)
    return Page(data=[_to_out(order) for order in orders], meta=meta)


async def delete_order(order_id: PydanticObjectId, owner_id: PydanticObjectId) -> None:
    if not await order_methods.delete_order(order_id, owner_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
```

```python
# app/controllers/auth.py
from fastapi import HTTPException, status

from app.methods import auth as auth_methods
from app.models.auth import LoginIn, RegisterIn, TokenPair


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


async def refresh(token: str) -> TokenPair:
    tokens = await auth_methods.refresh(token)
    if tokens is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in again")
    return tokens


async def logout(token: str) -> None:
    await auth_methods.logout(token)
```

## Routes and app

```python
# app/routes/user.py
from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, status

from app.controllers import user as user_controller
from app.models.user import UserCreate, UserOut
from app.utils.errors import error_responses
from app.utils.responses import Success
from app.utils.security import CurrentUserId, current_user_id

router = APIRouter(
    prefix="/users",
    tags=["users"],
    dependencies=[Depends(current_user_id)],
    responses=error_responses(401, 422),
)


@router.post("", status_code=status.HTTP_201_CREATED, responses=error_responses(409))
async def create_user(data: UserCreate) -> Success[UserOut]:
    return Success(data=await user_controller.create_user(data))


@router.get("/{user_id}", responses=error_responses(404))
async def get_user(user_id: PydanticObjectId, current: CurrentUserId) -> Success[UserOut]:
    return Success(data=await user_controller.get_user(user_id, current))
```

```python
# app/routes/order.py
from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, status

from app.controllers import order as order_controller
from app.models.order import OrderCreate, OrderOut
from app.utils.errors import error_responses
from app.utils.pagination import Pagination
from app.utils.responses import Page, Success
from app.utils.security import CurrentUserId, current_user_id

router = APIRouter(
    prefix="/orders",
    tags=["orders"],
    dependencies=[Depends(current_user_id)],
    responses=error_responses(401, 422),
)


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_order(data: OrderCreate, current: CurrentUserId) -> Success[OrderOut]:
    return Success(data=await order_controller.create_order(data, current))


@router.get("")
async def list_orders(params: Pagination, current: CurrentUserId) -> Page[OrderOut]:
    return await order_controller.list_orders(params, current)


@router.delete(
    "/{order_id}", status_code=status.HTTP_204_NO_CONTENT, responses=error_responses(404)
)
async def delete_order(order_id: PydanticObjectId, current: CurrentUserId) -> None:
    await order_controller.delete_order(order_id, current)
```

```python
# app/routes/auth.py
from fastapi import APIRouter, Depends, status

from app.controllers import auth as auth_controller
from app.models.auth import LoginIn, RefreshIn, RegisterIn, TokenPair
from app.utils.cookies import Tokens
from app.utils.errors import error_responses
from app.utils.rate_limit import RateLimit
from app.utils.responses import Success

router = APIRouter(prefix="/auth", tags=["auth"], responses=error_responses(422))
# 10 attempts in 15 minutes per address, for each of register and login.
sign_in_limit = RateLimit(attempts=10, minutes=15)


@router.post(
    "/register",
    status_code=status.HTTP_201_CREATED,
    responses=error_responses(409, 429),
    response_model_exclude_none=True,
    dependencies=[Depends(sign_in_limit)],
)
async def register(data: RegisterIn, tokens: Tokens) -> Success[TokenPair]:
    return tokens.send(await auth_controller.register(data))


@router.post(
    "/login",
    responses=error_responses(401, 429),
    response_model_exclude_none=True,
    dependencies=[Depends(sign_in_limit)],
)
async def login(data: LoginIn, tokens: Tokens) -> Success[TokenPair]:
    return tokens.send(await auth_controller.login(data))


@router.post("/refresh", responses=error_responses(401), response_model_exclude_none=True)
async def refresh(tokens: Tokens, data: RefreshIn | None = None) -> Success[TokenPair]:
    return tokens.send(await auth_controller.refresh(tokens.received(data)))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(tokens: Tokens, data: RefreshIn | None = None) -> None:
    await auth_controller.logout(tokens.received(data))
    tokens.clear()
```

```python
# app/main.py
from fastapi import FastAPI, Response, status

from app.routes import auth, order, user
from app.utils.db import lifespan
from app.utils.errors import register_error_handlers
from app.utils.readiness import Check, failed_checks


def create_app() -> FastAPI:
    app = FastAPI(title="API", lifespan=lifespan)
    register_error_handlers(app)
    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(user.router, prefix="/api/v1")
    app.include_router(order.router, prefix="/api/v1")

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    # Ready for traffic: add a check wherever a connection is opened.
    checks: dict[str, Check] = {}
    app.state.readiness_checks = checks

    @app.get("/ready")
    async def ready(response: Response) -> dict[str, object]:
        failed = await failed_checks(checks)
        if failed:
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "unavailable" if failed else "ok", "failed": failed}

    return app


app = create_app()
```

## Tests

These cover routes and controllers by replacing methods, so they need no database. `ASGITransport` does not run `lifespan`. Test the methods themselves against the user's `_test` database.

```python
# tests/conftest.py
from collections.abc import AsyncIterator

import pytest
from beanie import PydanticObjectId
from httpx import ASGITransport, AsyncClient

from app.main import create_app
from app.routes.auth import sign_in_limit
from app.utils.security import create_access_token
from app.utils.settings import get_settings


@pytest.fixture(autouse=True)
def settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MONGODB_URI", "mongodb://unused.invalid")
    monkeypatch.setenv("MONGODB_DB_NAME", "unused_test")
    monkeypatch.setenv("JWT_SECRET", "test-secret-that-is-at-least-32-bytes")
    get_settings.cache_clear()


@pytest.fixture
async def client() -> AsyncIterator[AsyncClient]:
    # Return the 500 response instead of raising it in the test.
    app = create_app()
    app.dependency_overrides[sign_in_limit] = lambda: None  # tested on its own
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test/api/v1") as ac:
        yield ac


@pytest.fixture
def user_id() -> PydanticObjectId:
    return PydanticObjectId()


@pytest.fixture
def auth_header(user_id: PydanticObjectId) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user_id)}"}
```

```python
# tests/test_auth.py
import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app
from app.methods import auth as auth_methods
from app.models.auth import TokenPair

BROWSER = {"x-auth-transport": "cookie"}


async def test_browser_token_stays_in_a_cookie(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    received: list[str] = []

    async def login(*_: str) -> TokenPair:
        return TokenPair(access_token="a1", refresh_token="r1")

    async def refresh(token: str) -> TokenPair:
        received.append(token)
        return TokenPair(access_token="a2", refresh_token="r2")

    monkeypatch.setattr(auth_methods, "login", login)
    monkeypatch.setattr(auth_methods, "refresh", refresh)
    account = {"email": "ada@example.com", "password": "correct horse battery"}

    response = await client.post("/auth/login", json=account, headers=BROWSER)
    header = response.headers["set-cookie"]
    assert header.startswith("refresh_token=r1;")
    assert "HttpOnly" in header and "Path=/api/v1/auth" in header and "SameSite=strict" in header
    assert response.json()["data"] == {"access_token": "a1"}

    cookie = {"cookie": "refresh_token=r1"}
    await client.post("/auth/refresh", headers=cookie)  # what another site can send
    await client.post("/auth/refresh", headers={**cookie, **BROWSER})
    assert received == ["", "r1"]


async def test_sign_in_attempts_are_limited(monkeypatch: pytest.MonkeyPatch) -> None:
    async def refuse(*_: str) -> None:
        return None

    monkeypatch.setattr(auth_methods, "login", refuse)
    account = {"email": "ada@example.com", "password": "wrong horse battery"}
    # An address of its own, so no other test's attempts are counted here.
    transport = ASGITransport(app=create_app(), client=("203.0.113.9", 1234))
    async with AsyncClient(transport=transport, base_url="http://test/api/v1") as ac:
        responses = [await ac.post("/auth/login", json=account) for _ in range(11)]

    assert [response.status_code for response in responses] == [401] * 10 + [429]
    assert int(responses[-1].headers["retry-after"]) > 0
```

```python
# tests/test_user.py
from types import SimpleNamespace
from typing import Any

import pytest
from beanie import PydanticObjectId
from httpx import AsyncClient

from app.methods import user as user_methods

BODY = {"name": "Ada", "email": "ada@example.com"}


def returns(value: Any) -> Any:
    async def fake(*_: Any) -> Any:
        return value

    return fake


async def test_user_routes_need_a_token(client: AsyncClient) -> None:
    response = await client.post("/users", json=BODY)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"


async def test_create_user(
    client: AsyncClient, auth_header: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    user = SimpleNamespace(id=PydanticObjectId(), **BODY)
    monkeypatch.setattr(user_methods, "create_user", returns(user))

    response = await client.post("/users", json=BODY, headers=auth_header)

    assert response.status_code == 201
    assert response.json() == {"success": True, "data": {"id": str(user.id), **BODY}, "meta": {}}


async def test_taken_email_conflicts(
    client: AsyncClient, auth_header: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(user_methods, "create_user", returns(None))

    response = await client.post("/users", json=BODY, headers=auth_header)

    assert response.status_code == 409


async def test_other_users_are_hidden(client: AsyncClient, auth_header: dict[str, str]) -> None:
    response = await client.get(f"/users/{PydanticObjectId()}", headers=auth_header)

    assert response.status_code == 404


async def test_short_password_is_rejected(client: AsyncClient) -> None:
    body = {"email": "ada@example.com", "password": "short"}
    response = await client.post("/auth/register", json=body)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_FAILED"
```

```python
# tests/test_order.py
from types import SimpleNamespace
from typing import Any

import pytest
from beanie import PydanticObjectId
from httpx import AsyncClient

from app.methods import order as order_methods


async def test_list_is_paginated(
    client: AsyncClient,
    auth_header: dict[str, str],
    user_id: PydanticObjectId,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    order = SimpleNamespace(id=PydanticObjectId(), title="Desk")

    async def fake(*args: Any) -> Any:
        assert args == (user_id, 10, 10)  # owner, skip, limit
        return [order], 11

    monkeypatch.setattr(order_methods, "list_orders", fake)

    response = await client.get("/orders?page=2&limit=10", headers=auth_header)

    assert response.json() == {
        "success": True,
        "data": [{"id": str(order.id), "title": "Desk"}],
        "meta": {"page": 2, "limit": 10, "total": 11},
    }


async def test_page_size_is_capped(client: AsyncClient, auth_header: dict[str, str]) -> None:
    response = await client.get("/orders?limit=101", headers=auth_header)

    assert response.status_code == 422


async def test_unexpected_errors_share_the_shape(
    client: AsyncClient,
    auth_header: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    async def fail(*_: Any) -> Any:
        raise RuntimeError("connection string and other internals")

    monkeypatch.setattr(order_methods, "list_orders", fail)

    response = await client.get("/orders", headers=auth_header)

    assert response.status_code == 500
    body = response.json()
    assert body["success"] is False
    assert body["error"]["code"] == "INTERNAL_SERVER_ERROR"
    assert body["error"]["message"] == "Something went wrong"
    assert "internals" not in response.text
    # The client gets the id that the log line carries, next to the traceback.
    assert f"request_id={body['error']['request_id']}" in caplog.text
    assert "RuntimeError" in caplog.text


async def test_errors_are_documented(client: AsyncClient) -> None:
    schema = (await client.get("http://test/openapi.json")).json()
    responses = schema["paths"]["/api/v1/orders/{order_id}"]["delete"]["responses"]

    for code in ("401", "404", "422"):
        content = responses[code]["content"]["application/json"]
        assert content["schema"] == {"$ref": "#/components/schemas/ErrorOut"}
```
