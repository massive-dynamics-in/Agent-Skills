# Project conventions (edit or delete this file)

These override the rest of the `nodejs-express` skill.

Code for this layout is in `conventions-examples.md`. Use it instead of the examples in `references/`, which follow the default layout.

## Folder layout

```
src/
├── server.ts       entry point
├── app.ts          builds the app
├── routes/         Express routers, one file per domain, plus index.ts
├── controllers/    request and response handling
├── methods/        business logic, called by controllers
├── models/         database models and queries
├── schemas/        Zod request schemas and inferred types
├── middlewares/    auth, validation, rate limiting, error handler
├── utils/          token helpers, error classes, logger, response helpers
└── config/         env loading and database connection
tests/
```

- `methods/` takes the place of `services/` and `repositories/`. Never create those folders.
- Flow: route -> controller -> method -> model. A layer imports only from the layers after it.
- One file per domain with the same singular name in every folder (`schemas/user.ts`, `models/user.ts`, `methods/user.ts`, `controllers/user.ts`, `routes/user.ts`). This overrides the plural file names of the `nodejs` skill.
- Model names are singular PascalCase; URL paths are kebab-case plurals (`/users`).

## API

- Plain REST only. No GraphQL, tRPC or gRPC.
- Base path `/api/v1`.
- Success: `{ "success": true, "data": {}, "meta": {} }`.
- Error: `{ "success": false, "error": { "code": "", "message": "", "details": [], "requestId": "" } }`.
- List endpoints take `page`/`limit` (default 20, maximum 100) and put `{ page, limit, total }` in `meta`.

## Auth

- JWT bearer tokens on every protected route: short-lived access token, rotated refresh token.

## Working style

- Never start, install or provision a database. The user provides a running one; ask for the connection URL if it is not configured.
- Ship tests with every change.
- If a request conflicts with these rules, say so briefly and offer the alternative that fits.
