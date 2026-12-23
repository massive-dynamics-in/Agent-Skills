# Project conventions (edit or delete this file)

These override the rest of the `python-fastapi` skill. Default stack: FastAPI, Beanie, MongoDB, uvicorn. A project on PostgreSQL keeps the same layout and rules, with SQLAlchemy models in `models/` and `DATABASE_URL`.

## Folder layout (by layer, instead of by domain)

Code for this layout is in `conventions-examples.md`. Use it instead of the examples in `references/`, which follow the domain layout.

```
app/
├── main.py          create_app, routers, error handlers
├── routes/          APIRouter per resource: paths, status codes, response_model
├── controllers/     request-level logic: call methods, raise HTTPException
├── methods/         business logic and data access; return documents or None
├── models/          database models and Pydantic schemas
└── utils/           settings, db lifespan, security, cookies, errors, pagination, rate limit, readiness
tests/
```

- Flow: route -> controller -> method -> model. A layer imports only from the layers after it.
- Never create `services/`, `repositories/`, `core/` or per-domain folders such as `app/users/`.
- One file per domain with the same name in every folder (`routes/user.py`, `controllers/user.py`, `methods/user.py`, `models/user.py`).
- Methods do not raise `HTTPException`; controllers do not query the database.
- Keep one list of all Documents in `utils/db.py`.

## Database is provided by the user

- Ask for the database URL and name for a new project or a database task. Do not assume `localhost` or reuse an old URL without confirmation.
- Never install, create or start a database: no `mongod`, `docker run`, compose service, `mongodb-memory-server`, `mongomock`, testcontainers, SQLite or other substitute.
- `MONGODB_URI` and `MONGODB_DB_NAME` (or `DATABASE_URL`) come from the environment, with no default URL. Only placeholders in `.env.example`.
- Without a database, verify statically (`python -c "import app.main"`, `app.openapi()`) and say that database behaviour was not exercised.
- Integration tests use a separate `<db>_test` database on the user's server.

## API

- 201 for create, 204 for delete, 404 for missing, 409 for duplicate keys.
- Success: `{success: true, data, meta}`, as a `Success` or a `Page`. List endpoints take `page`/`limit` (default 20, maximum 100) and put `{page, limit, total}` in `meta`.
- Error: `{success: false, error: {code, message, details, request_id}}`, unexpected ones included. Declare each route's error statuses with `error_responses()` so OpenAPI matches.
- JSON keys are snake_case.

## Soft delete (Beanie)

Every model that holds business data extends `SoftDeleteDocument`. Never hard-delete those documents. It builds on Beanie's `DocumentWithSoftDelete`, which already hides deleted documents from `find`, `find_one`, `get`, `count`, `aggregate` and `update_all`.

```python
# app/models/soft_delete.py
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any, Self

from beanie import DocumentWithSoftDelete, PydanticObjectId
from beanie.odm.queries.find import FindMany
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.results import DeleteResult

Criteria = Mapping[Any, Any] | bool
RESTORED: dict[str, Any] = {"deleted": False, "deleted_at": None, "deleted_by": None}


def _deleted(by: PydanticObjectId | None) -> dict[str, Any]:
    return {"deleted": True, "deleted_at": datetime.now(UTC), "deleted_by": by}


class SoftDeleteDocument(DocumentWithSoftDelete):
    """Beanie's soft delete plus what `mongoose-delete` offers.

    Writes go through queries because `save()` and `set()` cannot reach a deleted document.
    """

    deleted: bool = False
    deleted_by: PydanticObjectId | None = None

    async def delete(  # type: ignore[override]
        self,
        deleted_by: PydanticObjectId | None = None,
        session: AsyncClientSession | None = None,
    ) -> None:
        changes = _deleted(deleted_by)
        query = type(self).find({"_id": self.id}, session=session)
        # An already deleted document keeps its first date and user.
        if (await query.update({"$set": changes})).matched_count:
            self._apply(changes)

    async def restore(self, session: AsyncClientSession | None = None) -> None:
        await type(self).restore_where({"_id": self.id}, session=session)
        self._apply(RESTORED)

    async def hard_delete(  # type: ignore[override]
        self, session: AsyncClientSession | None = None
    ) -> DeleteResult | None:
        """Remove for good, whether or not it was soft-deleted first."""
        return await type(self).find_many_in_all({"_id": self.id}, session=session).delete()

    def _apply(self, changes: dict[str, Any]) -> None:
        for name, value in changes.items():
            setattr(self, name, value)

    @classmethod
    async def delete_by_id(
        cls,
        document_id: PydanticObjectId,
        deleted_by: PydanticObjectId | None = None,
        session: AsyncClientSession | None = None,
    ) -> bool:
        criteria = {"_id": document_id}
        return await cls.delete_where(criteria, deleted_by=deleted_by, session=session) == 1

    @classmethod
    async def delete_where(
        cls,
        *criteria: Criteria,
        deleted_by: PydanticObjectId | None = None,
        session: AsyncClientSession | None = None,
    ) -> int:
        query = cls.find(*criteria, session=session)
        return int((await query.update({"$set": _deleted(deleted_by)})).matched_count)

    @classmethod
    async def delete_all(  # type: ignore[override]
        cls,
        deleted_by: PydanticObjectId | None = None,
        session: AsyncClientSession | None = None,
    ) -> int:
        # Beanie's own delete_all is a hard delete.
        return await cls.delete_where(deleted_by=deleted_by, session=session)

    @classmethod
    async def restore_where(
        cls, *criteria: Criteria, session: AsyncClientSession | None = None
    ) -> int:
        query = cls.find_deleted(*criteria, session=session)
        return int((await query.update({"$set": RESTORED})).matched_count)

    @classmethod
    def find_deleted(
        cls, *criteria: Criteria, session: AsyncClientSession | None = None
    ) -> FindMany[Self]:
        return cls.find_many_in_all(*criteria, {"deleted": True}, session=session)

    @classmethod
    async def distinct(
        cls,
        key: str,
        filter: Mapping[str, Any] | None = None,
        session: AsyncClientSession | None = None,
        **kwargs: Any,
    ) -> list[Any]:
        # Beanie's own distinct includes deleted documents.
        active: dict[str, Any] = {"deleted_at": None}
        query = {"$and": [filter, active]} if filter else active
        return await super().distinct(key, query, session, **kwargs)
```

| `mongoose-delete` | `SoftDeleteDocument` |
|---|---|
| `doc.delete(userId)` | `await doc.delete(user_id)` |
| `Model.deleteById(id, userId)` | `await Model.delete_by_id(id, user_id)` |
| `Model.delete(filter, userId)` | `await Model.delete_where(filter, deleted_by=user_id)` |
| `doc.restore()`, `Model.restore(filter)` | `await doc.restore()`, `await Model.restore_where(filter)` |
| `findDeleted`, `findWithDeleted` | `Model.find_deleted()`, `Model.find_many_in_all()` |

- `find(...).delete()` and `find_one(...).delete()` are still hard deletes. Do not use them.
- Do not call `save()` on a deleted document. It tries to insert a duplicate. Call `restore()` first.
- `fetch_links=True` also returns deleted linked documents. Check `is_deleted()` on them.
- Do not use `Indexed(unique=True)` on these models. Use a partial index for uniqueness and a second index for lookups, as `app/models/user.py` in `conventions-examples.md` does.
- `Model.delete_where()` with no filter deletes everything. Never pass an unchecked filter.
- Deleting a parent does not cascade. Handle children in the method layer.
- Adding this to an existing collection needs a backfill of `deleted: false` before the index is created.
