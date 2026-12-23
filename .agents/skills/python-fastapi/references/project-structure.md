# FastAPI project structure

## New project

```bash
uv init --no-package --python 3.13 my-api     # pin a version every dependency supports
cd my-api
rm main.py
uv add "fastapi[standard]" pydantic-settings pyjwt
uv add --dev ruff mypy pytest pytest-asyncio httpx asgi-lifespan import-linter
```

Add to `pyproject.toml`, then set up the commit hook (the `python` skill's `references/git-hooks.md`):

```toml
[tool.ruff]
line-length = 100

[tool.ruff.lint]
select = ["E", "F", "I", "UP", "B", "SIM", "ASYNC", "S", "RUF"]

[tool.ruff.lint.per-file-ignores]
"tests/**" = ["S101", "S105", "S106"]

[tool.mypy]
strict = true
plugins = ["pydantic.mypy"]
files = ["app", "tests"]

[tool.pytest.ini_options]
pythonpath = ["."]
testpaths = ["tests"]
asyncio_mode = "auto"
asyncio_default_fixture_loop_scope = "function"

[tool.importlinter]
root_package = "app"

[[tool.importlinter.contracts]]
name = "router -> service -> models -> schemas"
type = "layers"
layers = ["router", "service", "(models)", "(schemas)"]
containers = ["app.products", "app.orders"]
```

`uv run lint-imports` fails when a lower layer imports a higher one. Add each new domain to `containers`, and run it in CI and before finishing.

uv does not stop you installing a release on a Python version it does not support, so check `requires-python` of key libraries before raising the pin.

## Layout

Group by domain:

```
app/
├── __init__.py
├── main.py              # create app, lifespan, routers, error handlers
├── core/                # settings, database, security, errors, readiness
└── orders/
    ├── __init__.py
    ├── router.py        # HTTP
    ├── schemas.py       # request and response models
    ├── service.py       # business logic
    └── models.py        # database models
tests/
```

Every package has an `__init__.py`.

## A resource end to end

```python
# app/core/errors.py
import logging
import re
from http import HTTPStatus
from typing import Literal
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException

logger = logging.getLogger(__name__)
REQUEST_ID = re.compile(r"[\w-]{1,128}")


class ErrorBody(BaseModel):
    code: str
    message: str
    details: list[dict[str, str]]
    request_id: str


class ErrorOut(BaseModel):
    """The error shape, for OpenAPI."""

    success: Literal[False]
    error: ErrorBody


class AppError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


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


async def app_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, AppError)  # noqa: S101
    return error_response(request, exc.status, exc.code, exc.message)


async def validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)  # noqa: S101
    # Field and message only. The submitted values are not echoed back.
    details = [
        {"field": ".".join(str(part) for part in error["loc"][1:]), "message": error["msg"]}
        for error in exc.errors()
    ]
    return error_response(request, 422, "VALIDATION_FAILED", "Invalid request", details)


async def http_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, HTTPException)  # noqa: S101
    headers = dict(exc.headers) if exc.headers else None
    code = HTTPStatus(exc.status_code).name
    return error_response(request, exc.status_code, code, str(exc.detail), headers=headers)


async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    # The traceback goes to the log. The client gets no internals.
    message = "Something went wrong"
    return error_response(request, 500, "INTERNAL_SERVER_ERROR", message, exc=exc)


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(HTTPException, http_error_handler)
    app.add_exception_handler(AppError, app_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.add_exception_handler(Exception, unhandled_error_handler)
```

Every success response is a `Success` or a `Page`, the `api-design` shapes with snake_case keys.

```python
# app/core/responses.py
from typing import Annotated, Any, Literal

from fastapi import Query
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


class PageParams(BaseModel):
    page: int = Field(default=1, ge=1)
    limit: int = Field(default=20, ge=1, le=100)

    @property
    def skip(self) -> int:
        return (self.page - 1) * self.limit


Pagination = Annotated[PageParams, Query()]
```

Settings and the current user. Every route needs a token unless it is deliberately public.

```python
# app/core/config.py
from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    jwt_secret: str = Field(min_length=32)
    cookie_secure: bool = True


@lru_cache
def get_settings() -> Settings:
    return Settings()
```

```python
# app/core/security.py
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import Settings, get_settings

bearer = HTTPBearer()


def current_user_id(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> str:
    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.jwt_secret,
            algorithms=["HS256"],
            options={"require": ["exp", "sub"]},
        )
    except jwt.InvalidTokenError as err:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token") from err
    return str(payload["sub"])


CurrentUserId = Annotated[str, Depends(current_user_id)]
```

Orders belong to the signed-in user: every query takes the owner, so one user can never read another's.

```python
# app/orders/schemas.py
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class OrderCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=200)


class OrderOut(BaseModel):
    id: UUID  # with Beanie, `PydanticObjectId` here and in the path parameter
    title: str
```

```python
# app/orders/service.py
from uuid import UUID, uuid4

from app.core.errors import AppError
from app.orders.schemas import OrderCreate, OrderOut


class OrderService:
    """Replace the dict with database access."""

    def __init__(self) -> None:
        self._orders: dict[UUID, tuple[str, OrderOut]] = {}

    async def create(self, data: OrderCreate, owner_id: str) -> OrderOut:
        order = OrderOut(id=uuid4(), title=data.title)
        self._orders[order.id] = (owner_id, order)
        return order

    async def get(self, order_id: UUID, owner_id: str) -> OrderOut:
        owner, order = self._orders.get(order_id, ("", None))
        # Someone else's order is reported as missing, so ids reveal nothing.
        if order is None or owner != owner_id:
            raise AppError(404, "NOT_FOUND", "Order not found")
        return order
```

```python
# app/orders/router.py
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from app.core.responses import Success
from app.core.security import CurrentUserId, current_user_id
from app.orders.schemas import OrderCreate, OrderOut
from app.orders.service import OrderService

router = APIRouter(prefix="/orders", tags=["orders"], dependencies=[Depends(current_user_id)])


def get_order_service(request: Request) -> OrderService:
    service: OrderService = request.app.state.order_service
    return service


Service = Annotated[OrderService, Depends(get_order_service)]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_order(
    data: OrderCreate, user_id: CurrentUserId, service: Service
) -> Success[OrderOut]:
    return Success(data=await service.create(data, user_id))


@router.get("/{order_id}")
async def get_order(order_id: UUID, user_id: CurrentUserId, service: Service) -> Success[OrderOut]:
    return Success(data=await service.get(order_id, user_id))
```

A list takes `page` and `limit` and returns a `Page`:

```python
# app/products/schemas.py
from pydantic import BaseModel


class ProductOut(BaseModel):
    id: int
    name: str
```

```python
# app/products/service.py
from app.products.schemas import ProductOut


class ProductService:
    """Replace the list with database access, which sorts, skips and limits there."""

    def __init__(self) -> None:
        names = ["Desk", "Chair", "Lamp"]
        self._products = [ProductOut(id=number, name=name) for number, name in enumerate(names, 1)]

    async def list_page(self, skip: int, limit: int) -> tuple[list[ProductOut], int]:
        return self._products[skip : skip + limit], len(self._products)
```

```python
# app/products/router.py
from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.responses import Page, PageMeta, Pagination
from app.products.schemas import ProductOut
from app.products.service import ProductService

router = APIRouter(prefix="/products", tags=["products"])


Service = Annotated[ProductService, Depends(ProductService)]


# Public on purpose: a catalogue anyone may read.
@router.get("")
async def list_products(params: Pagination, service: Service) -> Page[ProductOut]:
    products, total = await service.list_page(params.skip, params.limit)
    meta = PageMeta(page=params.page, limit=params.limit, total=total)
    return Page(data=products, meta=meta)
```

```python
# app/core/readiness.py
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
# app/main.py
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Response, status

from app.core.errors import ErrorOut, register_error_handlers
from app.core.readiness import Check, failed_checks
from app.orders.router import router as orders_router
from app.orders.service import OrderService
from app.products.router import router as products_router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.order_service = OrderService()  # open connections here
    yield
    # close connections here


def create_app() -> FastAPI:
    app = FastAPI(
        title="API",
        lifespan=lifespan,
        # Documents what is really sent, instead of FastAPI's own 422 shape.
        responses={"default": {"model": ErrorOut, "description": "Error"}},
    )
    register_error_handlers(app)
    app.include_router(products_router, prefix="/api/v1")
    app.include_router(orders_router, prefix="/api/v1")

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

Set `JWT_SECRET` (32 bytes or more) in `.env`, with a placeholder in `.env.example`.

FastAPI serves the API documentation at `/docs` and `/openapi.json`. For a private API, pass `openapi_url=None` to `FastAPI` in production. `/health` says the process is up; `/ready` answers 503 while a dependency cannot be reached, so point the load balancer's readiness probe at it.
