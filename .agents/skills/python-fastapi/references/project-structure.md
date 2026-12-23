# FastAPI project structure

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
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse


class AppError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


async def app_error_handler(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, AppError)  # noqa: S101
    return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, exc.status)


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, app_error_handler)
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
