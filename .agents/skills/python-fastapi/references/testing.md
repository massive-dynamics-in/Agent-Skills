# Testing FastAPI

```bash
uv add --dev pytest pytest-asyncio httpx asgi-lifespan
```

`httpx.ASGITransport` does not run `lifespan`, so wrap the app in `LifespanManager`.

```python
# tests/test_users.py
from collections.abc import AsyncIterator

import pytest
from asgi_lifespan import LifespanManager
from httpx import ASGITransport, AsyncClient

from app.main import create_app


@pytest.fixture
async def client() -> AsyncIterator[AsyncClient]:
    async with LifespanManager(create_app()) as manager:
        transport = ASGITransport(app=manager.app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            yield ac


async def test_create_and_fetch_user(client: AsyncClient) -> None:
    created = await client.post("/api/v1/users", json={"name": "Ada", "email": "ada@example.com"})
    assert created.status_code == 201

    fetched = await client.get(f"/api/v1/users/{created.json()['data']['id']}")
    assert fetched.json()["success"] is True
    assert fetched.json()["data"]["email"] == "ada@example.com"


async def test_list_is_paginated(client: AsyncClient) -> None:
    response = await client.get("/api/v1/products?page=2&limit=2")

    assert response.json()["meta"] == {"page": 2, "limit": 2, "total": 3}
    assert len(response.json()["data"]) == 1
    assert (await client.get("/api/v1/products?limit=101")).status_code == 422


async def test_duplicate_email_conflicts(client: AsyncClient) -> None:
    body = {"name": "Ada", "email": "ada@example.com"}
    await client.post("/api/v1/users", json=body)
    response = await client.post("/api/v1/users", json=body)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"


@pytest.mark.parametrize("body", [{"name": "Ada"}, {"name": "", "email": "a@example.com"}])
async def test_invalid_body(client: AsyncClient, body: dict[str, str]) -> None:
    response = await client.post("/api/v1/users", json=body)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_FAILED"
```

Requires `asyncio_mode = "auto"`.

## Rules

- Replace dependencies with `app.dependency_overrides[get_x] = fake_x`, and clear it afterwards.
- Cover success, validation, 401, 403, 404 and 409.
- Database tests use a dedicated test database, verified by name before any cleanup.
