# Project conventions (edit or delete this file)

These override the rest of the `nodejs-express` skill.

## Folder layout

```
src/
├── routes/         Express routers, one file per domain
├── controllers/    request and response handling
├── methods/        business logic and data access, called by controllers
├── models/         database models
├── middlewares/    auth, validation, rate limiting, error handler
├── utils/          token helpers, error classes, logger, response helpers
└── config/         env loading and database connection
```

- `methods/` takes the place of `services/`. Flow: route -> controller -> method -> model.
- One file per domain, same base name in every folder (`models/user`, `methods/user`, `controllers/user`, `routes/user`).
- Models are singular PascalCase; route paths are kebab-case plurals.

## API

- Plain REST only. No GraphQL, tRPC or gRPC.
- Base path `/api/v1`.
- Success: `{ "success": true, "data": {}, "meta": {} }`.
- Error: `{ "success": false, "error": { "code": "", "message": "", "details": [], "requestId": "" } }`.

## Auth

- JWT bearer tokens on every protected route: short-lived access token, rotated refresh token.

## Working style

- Never start, install or provision a database. The user provides a running one; ask for the connection URL if it is not configured.
- Ship tests with every change.
- If a request conflicts with these rules, say so briefly and offer the alternative that fits.
