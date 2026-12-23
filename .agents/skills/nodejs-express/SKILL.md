---
name: nodejs-express
description: Express 5 REST API development in TypeScript - routes, controllers, services, middleware, request validation, central error handling, security and API tests. Use when creating or changing an Express app, endpoint, router or middleware, or debugging Express request handling.
---

# Express

Use together with the `nodejs` skill (env, logger, errors, shutdown) and `typescript`.

If `conventions.md` exists in this folder, read it first. Its rules override this skill. (Delete the file to use community defaults.)

## Rules

- Flow: `route -> middleware -> controller -> service -> data access`. Controllers stay thin; services never see `req` or `res`.
- Validate `params`, `query` and `body` before the controller runs.
- Every route authenticates unless it is deliberately public, and queries for a user's records include the owner.
- One request id per request, in the logs, the error body and the `x-request-id` header.
- One error handler, registered last. Async errors reach it automatically in Express 5.
- `app.ts` builds the app; `server.ts` listens. Tests import `app.ts`.
- Secure by default: `helmet`, CORS allowlist, body size limit, rate limit on auth routes.
- `/health` says the process is up, `/ready` that its dependencies answer. The API is described at `/openapi.json` and `/docs`, outside production.
- Add packages by command (`npm install x`, `pnpm add x` or `yarn add x`, matching the lockfile), never by typing them into `package.json` and running a bare install.

## Express 5 differences (do not write Express 4 code)

- Rejected promises from handlers are forwarded to the error handler; no `asyncHandler` wrapper is needed.
- `req.query` is a read-only getter. Put parsed input elsewhere (`res.locals`).
- `req.body` is `undefined` without a body parser.
- Wildcards are named: `/files/*splat`. Optional segments use braces: `/users{/:id}`.

## Structure

Default: `routes/` -> `controllers/` -> `services/`, with `schemas/`, `middlewares/`, `config/` and `utils/` under `src/`. Read `references/project-structure.md` before creating a file.

With `conventions.md`, its layout (`routes/` -> `controllers/` -> `methods/` -> `models/`) replaces this one, and code comes from `conventions-examples.md`.

## References

| Task | Read |
|---|---|
| App setup, layout, a full resource | `references/project-structure.md` |
| Middleware, errors, auth, security, performance | `references/best-practices.md` |
| API and middleware tests | `references/testing.md` |
| Signup, login, refresh tokens | `references/auth.md` |

## New endpoint checklist

1. Zod schema, 2. service, 3. controller, 4. route with auth and validation, 5. mount the router, 6. tests for success and failure, 7. describe it in `schemas/openapi.ts`.
