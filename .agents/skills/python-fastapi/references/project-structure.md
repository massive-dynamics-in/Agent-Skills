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
containers = ["app.users"]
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


async def app_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, AppError)  # noqa: S101
    return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, exc.status)


async def validation_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)  # noqa: S101
    # Field and message only. The submitted values are not echoed back.
    details = [
        {"field": ".".join(str(part) for part in error["loc"]), "message": error["msg"]}
        for error in exc.errors()
    ]
    body = {"code": "VALIDATION_FAILED", "message": "Invalid request", "details": details}
    return JSONResponse({"error": body}, 422)


async def http_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, HTTPException)  # noqa: S101
    body = {"code": HTTPStatus(exc.status_code).name, "message": str(exc.detail)}
    return JSONResponse({"error": body}, exc.status_code, headers=exc.headers)


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(HTTPException, http_error_handler)
    app.add_exception_handler(AppError, app_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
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

from app.users.schemas import UserCreate, UserOut
from app.users.service import UserService

router = APIRouter(prefix="/users", tags=["users"])


def get_user_service(request: Request) -> UserService:
    service: UserService = request.app.state.user_service
    return service


Service = Annotated[UserService, Depends(get_user_service)]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_user(data: UserCreate, service: Service) -> UserOut:
    return await service.create(data)


@router.get("/{user_id}")
async def get_user(user_id: UUID, service: Service) -> UserOut:
    return await service.get(user_id)
```

```python
# app/main.py
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.core.errors import register_error_handlers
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
    app.include_router(users_router, prefix="/api/v1")

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
```

`EmailStr` needs `email-validator`, included in `fastapi[standard]`.
