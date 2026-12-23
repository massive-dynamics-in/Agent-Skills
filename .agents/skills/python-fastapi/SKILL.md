---
name: python-fastapi
description: FastAPI backend development - project structure, routers, Pydantic schemas, dependency injection, async database access with Beanie/MongoDB or SQLAlchemy/PostgreSQL, auth, error handling, uvicorn deployment and API testing. Use when creating or changing a FastAPI app, endpoint, schema or dependency, or building a Python REST API.
---

# FastAPI

Use together with the `python` skill. Database design rules: `mongodb` or `postgresql` skill.

If `conventions.md` exists in this folder, read it first. Its rules override this skill. (Delete the file to use community defaults.)

## Rules

- Separate request, response and storage models. Never return a database object without a response model.
- `Annotated[..., Depends()]` for dependencies.
- Create shared resources (database client, HTTP client) in `lifespan`, not at import time and not with `@app.on_event`.
- `async def` only with async libraries; blocking code goes in a plain `def` route (run in a thread pool).
- Settings via `pydantic-settings`; secrets have no defaults.
- Every route authenticates unless it is deliberately public, and queries for a user's records include the owner.
- Add packages by command (`uv add x`; in a pip project `pip install x` or `pip3 install x`, then `pip freeze > requirements.txt`), never by typing them into `pyproject.toml` or `requirements.txt`.

## Structure

Default: one package per domain, `app/<domain>/` with `router.py` -> `service.py` -> `models.py` and `schemas.py`, plus `app/core/`. Read `references/project-structure.md` before creating a file.

With `conventions.md`, its layout (`routes/` -> `controllers/` -> `methods/` -> `models/`) replaces this one, and code comes from `conventions-examples.md`.

## References

| Task | Read |
|---|---|
| Layout and a full resource | `references/project-structure.md` |
| Database (Beanie or SQLAlchemy) | `references/database.md` |
| Errors, auth, security, deployment | `references/best-practices.md` |
| Tests | `references/testing.md` |
| Signup, login, refresh tokens | `references/auth.md` |

```bash
uv add "fastapi[standard]" pydantic-settings
uv run fastapi dev app/main.py
```
