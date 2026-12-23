"""Check the queries SoftDeleteDocument sends. Run by check-examples.mjs inside the built app.

Driver calls are recorded and answered with empty results, so no server is contacted.
This checks the filters, not how MongoDB or its indexes behave.
"""

import asyncio
from typing import Any

from beanie import PydanticObjectId, init_beanie
from pymongo import AsyncMongoClient
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.results import DeleteResult, UpdateResult

from app.models.user import User

sent: list[tuple[str, Any]] = []


def recorder(name: str, result: Any) -> Any:
    async def call(_: Any, *args: Any, **kwargs: Any) -> Any:
        sent.append((name, args[0] if args else kwargs.get("filter")))
        return result

    return call


async def command(*_: Any, **__: Any) -> dict[str, str]:
    return {"version": "8.0.0"}


async def list_collection_names(*_: Any, **__: Any) -> list[str]:
    return []


class EmptyCursor:
    def __aiter__(self) -> "EmptyCursor":
        return self

    async def __anext__(self) -> Any:
        raise StopAsyncIteration

    async def to_list(self, *_: Any, **__: Any) -> list[Any]:
        return []


def find(_: Any, *args: Any, **kwargs: Any) -> EmptyCursor:
    sent.append(("find", kwargs.get("filter", args[0] if args else None)))
    return EmptyCursor()


async def expect(label: str, operation: Any, method: str, *, sees_deleted: bool) -> None:
    sent.clear()
    await operation
    calls = [(name, query) for name, query in sent if name == method]
    assert len(calls) == 1, f"{label}: expected one {method}, sent {sent}"
    hidden = "'deleted_at': None" in str(calls[0][1])
    assert hidden != sees_deleted, f"{label}: unexpected filter {calls[0][1]}"
    hard = [name for name, _ in sent if name.startswith("delete_")]
    assert method == "delete_many" or not hard, f"{label}: hard delete in {sent}"


async def main() -> None:
    AsyncDatabase.command = command  # type: ignore[assignment]
    AsyncDatabase.list_collection_names = list_collection_names  # type: ignore[assignment]
    matched = UpdateResult({"n": 1, "nModified": 1}, acknowledged=True)
    for name, result in [
        ("find_one", None),
        ("count_documents", 0),
        ("distinct", []),
        ("update_many", matched),
        ("delete_many", DeleteResult({"n": 1}, acknowledged=True)),
        ("delete_one", DeleteResult({"n": 1}, acknowledged=True)),
    ]:
        setattr(AsyncCollection, name, recorder(name, result))
    AsyncCollection.find = find  # type: ignore[assignment]

    # A host that cannot resolve, so a call that is not recorded fails and never reaches a database.
    client: AsyncMongoClient[dict[str, Any]] = AsyncMongoClient(
        "mongodb://unused.invalid", connect=False, serverSelectionTimeoutMS=200
    )
    await init_beanie(database=client["unused"], document_models=[User], skip_indexes=True)
    user = User(id=PydanticObjectId(), email="ada@example.com")

    await expect("find", User.find().to_list(), "find", sees_deleted=False)
    await expect("get", User.get(user.id), "find_one", sees_deleted=False)
    await expect("count", User.count(), "count_documents", sees_deleted=False)
    await expect("distinct", User.distinct("email"), "distinct", sees_deleted=False)

    await expect("delete", user.delete(PydanticObjectId()), "update_many", sees_deleted=False)
    assert user.deleted and user.is_deleted() and user.deleted_by
    await expect("restore", user.restore(), "update_many", sees_deleted=True)
    assert not user.deleted and not user.is_deleted() and user.deleted_by is None

    await expect("delete_by_id", User.delete_by_id(user.id), "update_many", sees_deleted=False)
    await expect("delete_all", User.delete_all(), "update_many", sees_deleted=False)
    await expect("find_deleted", User.find_deleted().to_list(), "find", sees_deleted=True)
    await expect("hard_delete", user.hard_delete(), "delete_many", sees_deleted=True)
    print("soft delete OK")


asyncio.run(main())
