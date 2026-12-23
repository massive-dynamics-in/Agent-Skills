# Errors, auth, security, deployment

## Errors

Services raise `AppError`; handlers convert it, and log each error response with the `request_id` they send. Invalid input returns 422 without echoing the submitted values. `AppError`, `HTTPException`, validation and unhandled errors all use the `api-design` error shape (see `references/project-structure.md`). Never enable `debug=True` in production.

## Auth

- `current_user_id` in `app/core/security.py` (`references/project-structure.md`) verifies the token. Add `issuer` and `audience` checks when you set them.
- Put `dependencies=[Depends(current_user_id)]` on every router that is not deliberately public.
- `uv add pyjwt argon2-cffi`; hash passwords with `argon2.PasswordHasher`.
- Argon2 is CPU-bound: call it from a `def` route or `asyncio.to_thread`.
- Check ownership of the specific record in the service.

## Security

- `CORSMiddleware` with explicit origins.
- Limit request size at the proxy.
- Rate-limit auth endpoints (proxy, gateway or a library such as `slowapi`).
- `TrustedHostMiddleware` when exposed directly.
- Disable docs in production if the API is private: `FastAPI(docs_url=None, openapi_url=None)`.

## Performance

- Never block the loop inside `async def`.
- Call other services with `httpx` (axios is JavaScript only): reuse one `httpx.AsyncClient` created in `lifespan`, with timeouts.
- `BackgroundTasks` only for small fire-and-forget work; use a queue (arq, Celery) for anything that must not be lost.

## Deployment

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers
```

No `--reload` in production. In containers run one process per container and scale with replicas; on a single VM use `--workers`. State in process memory is not shared between workers. Only trust forwarded headers from your proxy (`--forwarded-allow-ips`).
