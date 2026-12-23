# Database access

Use one of these, matching the project.

Type checking settings classes needs the `pydantic.mypy` plugin (see the `python` skill).

Paths below follow the domain layout. If `conventions.md` exists, use `conventions-examples.md` instead.

## MongoDB with Beanie

```bash
uv add beanie
```

Beanie 2.x uses PyMongo's `AsyncMongoClient` (Beanie 1.x used Motor). Check `requires-python` of the installed release: Beanie 2.2 does not support Python 3.14.

```python
# app/core/config.py
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    mongodb_uri: str
    mongodb_db_name: str


@lru_cache
def get_settings() -> Settings:
    return Settings()
```

```python
# app/users/models.py
from datetime import UTC, datetime
from typing import Annotated

from beanie import Document, Indexed
from pydantic import EmailStr, Field


class User(Document):
    name: str
    email: Annotated[EmailStr, Indexed(unique=True)]
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))

    class Settings:
        name = "users"
```

```python
# app/core/mongo.py
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from beanie import init_beanie
from fastapi import FastAPI
from pymongo import AsyncMongoClient

from app.core.config import get_settings
from app.users.models import User


@asynccontextmanager
async def mongo_lifespan(_: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    client: AsyncMongoClient[dict[str, object]] = AsyncMongoClient(
        settings.mongodb_uri, serverSelectionTimeoutMS=5000
    )
    await init_beanie(database=client[settings.mongodb_db_name], document_models=[User])
    yield
    await client.close()
```

- Every `Document` must be listed in `document_models`.
- Catch `pymongo.errors.DuplicateKeyError` and return 409.
- Partial updates: `data.model_dump(exclude_unset=True)` then `await doc.set(...)`.
- Paginate lists with `page`/`limit` and a capped limit: `.skip((page - 1) * limit).limit(limit)`.

## PostgreSQL with SQLAlchemy 2

```bash
uv add "sqlalchemy[asyncio]" asyncpg alembic
```

```python
# app/core/database.py
from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


def make_sessionmaker(url: str) -> async_sessionmaker[AsyncSession]:
    engine = create_async_engine(url, pool_pre_ping=True)  # postgresql+asyncpg://...
    return async_sessionmaker(engine, expire_on_commit=False)


async def session_scope(
    sessions: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    async with sessions() as session, session.begin():
        yield session
```

Wrap `session_scope` in a dependency: one session and one transaction per request. Use `Depends(..., scope="function")` if the commit must finish before the response is sent. Never share a session between concurrent tasks. Lazy loading does not work in async code, so use `selectinload`/`joinedload`. Schema changes go through Alembic.
