# Database access

Use one of these, matching the project.

Type checking settings classes needs the `pydantic.mypy` plugin (see the `python` skill).

Paths below follow the domain layout. If `conventions.md` exists, use `conventions-examples.md` instead.

## MongoDB with Beanie

```bash
uv add beanie
```

Beanie 2.x uses PyMongo's `AsyncMongoClient` (Beanie 1.x used Motor). Check `requires-python` of the installed release: Beanie 2.2 does not support Python 3.14.

Add the connection to `Settings` in `app/core/config.py` (`references/project-structure.md`):

```python
# add to class Settings
    mongodb_uri: str
    mongodb_db_name: str
```

```python
# app/orders/models.py
from datetime import UTC, datetime
from typing import ClassVar

from beanie import Document
from pydantic import Field


class Order(Document):
    owner_id: str
    title: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))

    class Settings:
        name = "orders"
        indexes: ClassVar = ["owner_id"]
```

```python
# app/core/mongo.py
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from beanie import init_beanie
from fastapi import FastAPI
from pymongo import AsyncMongoClient

from app.core.config import get_settings
from app.orders.models import Order


@asynccontextmanager
async def mongo_lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    client: AsyncMongoClient[dict[str, object]] = AsyncMongoClient(
        settings.mongodb_uri, serverSelectionTimeoutMS=5000
    )
    await init_beanie(database=client[settings.mongodb_db_name], document_models=[Order])
    app.state.readiness_checks["mongodb"] = lambda: client.admin.command("ping")
    yield
    await client.close()
```

- Every `Document` must be listed in `document_models`.
- Ids are ObjectIds: use `PydanticObjectId` in schemas and path parameters.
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

Register `/ready`'s check in `lifespan`, with a function that runs `select 1` in a session. Wrap `session_scope` in a dependency: one session and one transaction per request. Use `Depends(..., scope="function")` if the commit must finish before the response is sent. Never share a session between concurrent tasks. Lazy loading does not work in async code, so use `selectinload`/`joinedload`. Schema changes go through Alembic.
