# Testing FastAPI

```bash
uv add --dev pytest pytest-asyncio httpx asgi-lifespan
```

`httpx.ASGITransport` does not run `lifespan`, so wrap the app in `LifespanManager`.

```python
# tests/test_orders.py
import logging
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import jwt
import pytest
from asgi_lifespan import LifespanManager
from httpx import ASGITransport, AsyncClient

from app.core.config import get_settings
from app.main import create_app

SECRET = "test-secret-that-is-at-least-32-bytes"


def token_for(user_id: str) -> dict[str, str]:
    claims = {"sub": user_id, "exp": datetime.now(UTC) + timedelta(minutes=5)}
    return {"Authorization": f"Bearer {jwt.encode(claims, SECRET, algorithm='HS256')}"}


@pytest.fixture
async def client(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[AsyncClient]:
    monkeypatch.setenv("JWT_SECRET", SECRET)
    get_settings.cache_clear()
    async with LifespanManager(create_app()) as manager:
        transport = ASGITransport(app=manager.app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            yield ac


async def test_orders_need_a_token(client: AsyncClient) -> None:
    response = await client.post("/api/v1/orders", json={"title": "Desk"})

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"


async def test_an_order_is_returned_to_its_owner_only(client: AsyncClient) -> None:
    owner, other = token_for(str(uuid4())), token_for(str(uuid4()))
    created = await client.post("/api/v1/orders", json={"title": "Desk"}, headers=owner)
    assert created.status_code == 201
    url = f"/api/v1/orders/{created.json()['data']['id']}"

    fetched = await client.get(url, headers=owner)
    assert fetched.json()["success"] is True
    assert fetched.json()["data"]["title"] == "Desk"
    assert (await client.get(url, headers=other)).status_code == 404


@pytest.mark.parametrize("body", [{}, {"title": ""}, {"title": "Desk", "owner_id": "someone"}])
async def test_invalid_body(client: AsyncClient, body: dict[str, str]) -> None:
    response = await client.post("/api/v1/orders", json=body, headers=token_for("u1"))

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_FAILED"


async def test_list_is_paginated(client: AsyncClient) -> None:
    response = await client.get("/api/v1/products?page=2&limit=2")

    assert response.json()["meta"] == {"page": 2, "limit": 2, "total": 3}
    assert len(response.json()["data"]) == 1
    assert (await client.get("/api/v1/products?limit=101")).status_code == 422


async def test_an_error_can_be_found_in_the_log(
    client: AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.WARNING):
        response = await client.get("/api/v1/nope", headers={"x-request-id": "trace-123"})

    assert response.json()["error"]["request_id"] == "trace-123"
    assert response.headers["x-request-id"] == "trace-123"
    assert "request_id=trace-123" in caplog.text


async def test_openapi_describes_the_real_errors(client: AsyncClient) -> None:
    schema = (await client.get("/openapi.json")).json()

    assert "HTTPValidationError" not in schema["components"]["schemas"]
    responses = schema["paths"]["/api/v1/orders"]["post"]["responses"]
    error = responses["default"]["content"]["application/json"]["schema"]
    assert error == {"$ref": "#/components/schemas/ErrorOut"}


async def test_ready_reports_what_cannot_be_reached() -> None:
    async def down() -> None:
        raise ConnectionError("no route to the database")

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        assert (await ac.get("/ready")).status_code == 200
        app.state.readiness_checks["database"] = down
        response = await ac.get("/ready")

    assert response.status_code == 503
    assert response.json() == {"status": "unavailable", "failed": ["database"]}
```

Requires `asyncio_mode = "auto"`.

## Rules

- Replace dependencies with `app.dependency_overrides[get_x] = fake_x`, and clear it afterwards.
- Cover success, validation, 401, 403, 404 and 409.
- Database tests use a dedicated test database, verified by name before any cleanup.
