# FastAPI project structure

## New project

```bash
uv init --no-package --python 3.13 my-api     # pin a version every dependency supports
cd my-api
rm main.py
uv add "fastapi[standard]" pydantic-settings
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
containers = ["app.products", "app.users"]
```

`uv run lint-imports` fails when a lower layer imports a higher one. Add each new domain to `containers`, and run it in CI and before finishing.

uv does not stop you installing a release on a Python version it does not support, so check `requires-python` of key libraries before raising the pin.

## Layout

Group by domain:

```
app/
├── __init__.py
├── main.py              # create app, lifespan, routers, error handlers
├── core/                # settings, database, security, errors
└── users/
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
from http import HTTPStatus
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException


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
) -> JSONResponse:
    error = {
        "code": code,
        "message": message,
        "details": details or [],
        "request_id": request.headers.get("x-request-id") or str(uuid4()),
    }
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


async def unhandled_error_handler(request: Request, _: Exception) -> JSONResponse:
    # The server still logs the traceback. The client gets no internals.
    return error_response(request, 500, "INTERNAL_SERVER_ERROR", "Something went wrong")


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

```python
# app/users/schemas.py
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    email: EmailStr


class UserOut(BaseModel):
    id: UUID
    name: str
    email: EmailStr
```

```python
# app/users/service.py
from uuid import UUID, uuid4

from app.core.errors import AppError
from app.users.schemas import UserCreate, UserOut


class UserService:
    """Replace the dict with database access."""

    def __init__(self) -> None:
        self._users: dict[UUID, UserOut] = {}

    async def create(self, data: UserCreate) -> UserOut:
        if any(user.email == data.email for user in self._users.values()):
            raise AppError(409, "CONFLICT", "Email already registered")
        user = UserOut(id=uuid4(), **data.model_dump())
        self._users[user.id] = user
        return user

    async def get(self, user_id: UUID) -> UserOut:
        user = self._users.get(user_id)
        if user is None:
            raise AppError(404, "NOT_FOUND", "User not found")
        return user
```

```python
# app/users/router.py
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from app.core.responses import Success
from app.users.schemas import UserCreate, UserOut
from app.users.service import UserService

router = APIRouter(prefix="/users", tags=["users"])


def get_user_service(request: Request) -> UserService:
    service: UserService = request.app.state.user_service
    return service


Service = Annotated[UserService, Depends(get_user_service)]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_user(data: UserCreate, service: Service) -> Success[UserOut]:
    return Success(data=await service.create(data))


@router.get("/{user_id}")
async def get_user(user_id: UUID, service: Service) -> Success[UserOut]:
    return Success(data=await service.get(user_id))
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


@router.get("")
async def list_products(params: Pagination, service: Service) -> Page[ProductOut]:
    products, total = await service.list_page(params.skip, params.limit)
    meta = PageMeta(page=params.page, limit=params.limit, total=total)
    return Page(data=products, meta=meta)
```

```python
# app/main.py
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.core.errors import register_error_handlers
from app.products.router import router as products_router
from app.users.router import router as users_router
from app.users.service import UserService


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.user_service = UserService()  # open connections here
    yield
    # close connections here


def create_app() -> FastAPI:
    app = FastAPI(title="API", lifespan=lifespan)
    register_error_handlers(app)
    app.include_router(products_router, prefix="/api/v1")
    app.include_router(users_router, prefix="/api/v1")

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
```

`EmailStr` needs `email-validator`, included in `fastapi[standard]`.
