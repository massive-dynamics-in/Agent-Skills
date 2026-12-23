# NestJS best practices

## Request pipeline

middleware → guards → interceptors (before) → pipes → handler → interceptors (after) → exception filters

| Need | Use |
|---|---|
| authentication, authorization | guard |
| validation, transformation | pipe |
| logging, timing, response mapping, caching | interceptor |
| error to response mapping | exception filter |

Register global ones with `APP_GUARD`, `APP_PIPE`, `APP_INTERCEPTOR`, `APP_FILTER` providers so they can inject dependencies and apply in e2e tests.

## Dependency injection

- Constructor injection only.
- "Nest can't resolve dependencies" usually means the provider is not in this module's `providers`, or the module exporting it is not imported.
- A circular dependency is a design smell: extract the shared part instead of reaching for `forwardRef`.
- Default scope is singleton. Request scope propagates to consumers and costs performance.
- Interfaces do not exist at runtime: inject them with a token and `@Inject(TOKEN)`.
- With decorator injection, a class you inject must be imported as a value, not `import type`.

## Configuration

Use `@nestjs/config` with `ConfigModule.forRoot({ isGlobal: true, validationSchema })` (check the accepted schema type for your version) and inject `ConfigService`. No `process.env` in feature code.

## Database

Prefer the first-party module for the chosen store (`@nestjs/mongoose`, `@nestjs/drizzle`, `@nestjs/typeorm`). Keep queries in a repository or the service, never in controllers. Also follow the `mongodb` or `postgresql` skill if present.

## Errors

Throw `NotFoundException`, `ConflictException`, `ForbiddenException` and so on. For non-HTTP contexts, throw domain errors and map them in a filter. Never leak internal messages.

## Security

- Global authentication guard; mark public routes explicitly with a `@Public()` decorator.
- `@nestjs/throttler` for rate limiting, `helmet`, a CORS allowlist, body size limits.
- Object-level checks belong in the service.

## Operations

`app.enableShutdownHooks()`, health checks with `@nestjs/terminus`, structured logs with a request id, OpenAPI with `@nestjs/swagger`, queues with `@nestjs/bullmq`.
