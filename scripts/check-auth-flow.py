"""Run the auth, user and order code of the FastAPI conventions examples. Run by check-examples.mjs.

The driver calls it makes are answered from dictionaries, so no server is contacted.
This checks the code paths, not how MongoDB or its indexes behave.
"""

import asyncio
from typing import Any

from beanie import init_beanie
from bson import ObjectId
from httpx import ASGITransport, AsyncClient
from pymongo import AsyncMongoClient
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import DuplicateKeyError
from pymongo.results import DeleteResult, InsertOneResult, UpdateResult

from app.main import create_app
from app.utils.db import DOCUMENTS

data: dict[str, list[dict[str, Any]]] = {}
UNIQUE = {"users": "email", "refresh_tokens": "token_hash"}


def rows(collection: Any) -> list[dict[str, Any]]:
    return data.setdefault(collection.name, [])


def matches(row: dict[str, Any], query: dict[str, Any]) -> bool:
    for key, value in query.items():
        if key == "$and":
            if not all(matches(row, part) for part in value):
                return False
        else:
            assert not key.startswith("$") and not isinstance(value, dict), f"unsupported {query}"
            if row.get(key) != value:
                return False
    return True


def first(collection: Any, query: dict[str, Any]) -> dict[str, Any] | None:
    return next((row for row in rows(collection) if matches(row, query)), None)


async def insert_one(self: Any, document: dict[str, Any], *_: Any, **__: Any) -> InsertOneResult:
    key = UNIQUE.get(self.name)
    if key and any(row[key] == document[key] for row in rows(self)):
        raise DuplicateKeyError("duplicate key")
    document.setdefault("_id", ObjectId())  # as the driver does
    rows(self).append(dict(document))
    return InsertOneResult(document["_id"], acknowledged=True)


async def find_one(self: Any, *args: Any, **kwargs: Any) -> dict[str, Any] | None:
    row = first(self, args[0] if args else kwargs["filter"])
    return dict(row) if row else None


async def find_one_and_update(
    self: Any, query: dict[str, Any], update: dict[str, Any], *_: Any, **__: Any
) -> dict[str, Any] | None:
    """Return the document as it was before, which is what the code asks for."""
    row = first(self, query)
    if row is None:
        return None
    before = dict(row)
    row.update(update["$set"])
    return before


async def delete_many(self: Any, query: dict[str, Any], *_: Any, **__: Any) -> DeleteResult:
    kept = [row for row in rows(self) if not matches(row, query)]
    removed = len(rows(self)) - len(kept)
    data[self.name] = kept
    return DeleteResult({"n": removed}, acknowledged=True)


async def update_many(
    self: Any, query: dict[str, Any], update: dict[str, Any], *_: Any, **__: Any
) -> UpdateResult:
    found = [row for row in rows(self) if matches(row, query)]
    for row in found:
        row.update(update["$set"])
    return UpdateResult({"n": len(found), "nModified": len(found)}, acknowledged=True)


async def count_documents(self: Any, query: dict[str, Any], *_: Any, **__: Any) -> int:
    return sum(matches(row, query) for row in rows(self))


class Cursor:
    def __init__(self, found: list[dict[str, Any]]) -> None:
        self.found = iter(found)

    def __aiter__(self) -> "Cursor":
        return self

    async def __anext__(self) -> dict[str, Any]:
        try:
            return next(self.found)
        except StopIteration:
            raise StopAsyncIteration from None

    async def to_list(self, *_: Any, **__: Any) -> list[dict[str, Any]]:
        return list(self.found)


def find(self: Any, *args: Any, **kwargs: Any) -> Cursor:
    query = kwargs.get("filter", args[0] if args else {})
    found = [dict(row) for row in rows(self) if matches(row, query)]
    for key, direction in reversed(kwargs.get("sort") or []):
        found.sort(key=lambda row: row[key], reverse=direction < 0)
    skip, limit = kwargs.get("skip") or 0, kwargs.get("limit") or 0
    return Cursor(found[skip : skip + limit if limit else None])


async def command(*_: Any, **__: Any) -> dict[str, str]:
    return {"version": "8.0.0"}


async def list_collection_names(*_: Any, **__: Any) -> list[str]:
    return []


async def main() -> None:
    AsyncDatabase.command = command  # type: ignore[assignment]
    AsyncDatabase.list_collection_names = list_collection_names  # type: ignore[assignment]
    fakes: list[Any] = [insert_one, find_one, find_one_and_update, delete_many]
    for fake in [*fakes, update_many, count_documents, find]:
        setattr(AsyncCollection, fake.__name__, fake)

    # A host that cannot resolve, so a call that is not faked fails and never reaches a database.
    mongo: AsyncMongoClient[dict[str, Any]] = AsyncMongoClient(
        "mongodb://unused.invalid", connect=False, tz_aware=True, serverSelectionTimeoutMS=200
    )
    await init_beanie(database=mongo["unused"], document_models=DOCUMENTS, skip_indexes=True)

    # ASGITransport does not run lifespan, so the real database setup never happens.
    transport = ASGITransport(app=create_app())
    async with AsyncClient(transport=transport, base_url="http://test/api/v1") as client:

        async def post(path: str, body: dict[str, Any], status: int, **kwargs: Any) -> Any:
            response = await client.post(path, json=body, **kwargs)
            assert response.status_code == status, f"{path}: {response.status_code} {response.text}"
            return response.json() if response.content else None

        account = {"email": "ada@example.com", "password": "correct horse battery"}
        tokens = await post("/auth/register", account, 201)
        await post("/auth/register", account, 409)
        await post("/auth/login", account, 200)
        await post("/auth/login", {**account, "password": "wrong horse battery"}, 401)
        await post("/auth/login", {**account, "email": "nobody@example.com"}, 401)

        headers = {"Authorization": f"Bearer {tokens['data']['access_token']}"}
        own_id = str(data["users"][0]["_id"])
        assert (await client.get(f"/users/{own_id}", headers=headers)).status_code == 200
        new_user = {"name": "Grace", "email": "Grace@example.com"}
        created = await post("/users", new_user, 201, headers=headers)
        assert created["data"]["email"] == "grace@example.com"
        await post("/users", new_user, 409, headers=headers)

        first_refresh = {"refresh_token": tokens["data"]["refresh_token"]}
        rotated = await post("/auth/refresh", first_refresh, 200)
        # Reusing a token revokes the whole login, the new token included.
        await post("/auth/refresh", first_refresh, 401)
        await post("/auth/refresh", {"refresh_token": rotated["data"]["refresh_token"]}, 401)

        async def listed(who: dict[str, str], query: str = "") -> tuple[list[str], int]:
            body = (await client.get(f"/orders{query}", headers=who)).json()
            return [order["title"] for order in body["data"]], body["meta"]["total"]

        desk = (await post("/orders", {"title": "Desk"}, 201, headers=headers))["data"]
        chair = (await post("/orders", {"title": "Chair"}, 201, headers=headers))["data"]
        assert await listed(headers, "?limit=1") == (["Chair"], 2)
        assert await listed(headers, "?limit=1&page=2") == (["Desk"], 2)

        other = await post("/auth/register", {**account, "email": "eve@example.com"}, 201)
        others = {"Authorization": f"Bearer {other['data']['access_token']}"}
        assert await listed(others) == ([], 0)
        assert (await client.delete(f"/orders/{chair['id']}", headers=others)).status_code == 404

        assert (await client.delete(f"/orders/{desk['id']}", headers=headers)).status_code == 204
        assert (await client.delete(f"/orders/{desk['id']}", headers=headers)).status_code == 404
        assert await listed(headers) == (["Chair"], 1)
        assert len(data["orders"]) == 2, "a soft delete keeps the document"

        browser = {"x-auth-transport": "cookie"}
        response = await client.post("/auth/login", json=account, headers=browser)
        assert response.status_code == 200 and "refresh_token" not in response.json()["data"]
        cookie = {"cookie": response.headers["set-cookie"].split(";")[0]}
        assert (await client.post("/auth/refresh", headers=cookie)).status_code == 401
        renewed = await client.post("/auth/refresh", headers={**cookie, **browser})
        assert renewed.status_code == 200
        cookie = {"cookie": renewed.headers["set-cookie"].split(";")[0]}
        ended = await client.post("/auth/logout", headers={**cookie, **browser})
        assert ended.status_code == 204 and "Max-Age=0" in ended.headers["set-cookie"]
        after = await client.post("/auth/refresh", headers={**cookie, **browser})
        assert after.status_code == 401

        again = await post("/auth/login", account, 200)
        last = {"refresh_token": again["data"]["refresh_token"]}
        await post("/auth/logout", last, 204)
        await post("/auth/refresh", last, 401)
    print("auth flow OK")


asyncio.run(main())
