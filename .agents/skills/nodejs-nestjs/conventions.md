# Project conventions (edit or delete this file)

These override the rest of the `nodejs-nestjs` skill.

Code for this layout is in `conventions-examples.md`. Use it instead of the example in `references/project-structure.md`, which follows the default layout.

## Folder layout

```
src/
├── common/              guard, error filter, envelope, validation pipe, pagination
├── config/
├── configure-app.ts     global prefix and interceptor, shared with e2e tests
└── orders/
    ├── orders.module.ts
    ├── orders.controller.ts   request and response handling
    ├── orders.methods.ts      business logic and data access (takes the place of the service)
    ├── order.model.ts         database model
    └── dto/
```

- Flow: controller -> methods -> model. Guards and pipes do what middleware and validation do elsewhere.
- Do not use `nest g resource`; it creates a service and entities. Generate the pieces:
  ```bash
  npx nest g module orders
  npx nest g controller orders --no-spec
  npx nest g provider orders/orders.methods --flat --no-spec
  ```
- One folder per domain. Models are singular PascalCase; route paths are kebab-case plurals.

## API

- Plain REST only. No GraphQL, tRPC or gRPC.
- Base path `/api/v1`.
- Success: `{ "success": true, "data": {}, "meta": {} }`. List handlers take `page`/`limit` (default 20, maximum 100) and return `Paginated`, which fills `meta`.
- Error: `{ "success": false, "error": { "code": "", "message": "", "details": [], "requestId": "" } }`.

The envelope, error filter and pagination come from `common/` as in `references/project-structure.md`. Add the prefix:

```ts
// src/configure-app.ts
import type { INestApplication } from "@nestjs/common";

/** Call from main.ts and from e2e tests. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix("api/v1");
}
```

## Auth

- JWT bearer tokens on every protected route through a global guard: short-lived access token, rotated refresh token.

## Working style

- Never start, install or provision a database. The user provides a running one; ask for the connection URL if it is not configured.
- Ship tests with every change.
- If a request conflicts with these rules, say so briefly and offer the alternative that fits.
