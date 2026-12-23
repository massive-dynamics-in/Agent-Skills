# Project conventions (edit or delete this file)

These override the rest of the `nodejs-nestjs` skill.

Code for this layout is in `conventions-examples.md`. Use it instead of the example in `references/project-structure.md`, which follows the default layout.

## Folder layout

```
src/
├── common/              guard, filter, envelope interceptor, pagination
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
- Success: `{ "success": true, "data": {}, "meta": {} }`. Return `Paginated` from a list handler to fill `meta`.
- Error: `{ "success": false, "error": { "code": "", "message": "", "details": [], "requestId": "" } }`.

```ts
// src/common/envelope.interceptor.ts
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from "@nestjs/common";
import { map, type Observable } from "rxjs";

export class Paginated<T> {
  constructor(
    readonly items: T[],
    readonly meta: { page: number; limit: number; total: number },
  ) {}
}

@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next.handle().pipe(
      map((result: unknown) =>
        result instanceof Paginated
          ? {
              success: true,
              data: result.items as unknown[],
              meta: result.meta,
            }
          : { success: true, data: result, meta: {} },
      ),
    );
  }
}
```

```ts
// src/configure-app.ts
import type { INestApplication } from "@nestjs/common";
import { EnvelopeInterceptor } from "./common/envelope.interceptor.js";

/** Call from main.ts and from e2e tests. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix("api/v1");
  app.useGlobalInterceptors(new EnvelopeInterceptor());
}
```

For errors, use this in place of the filter in `references/best-practices.md`:

```ts
// src/common/api-exception.filter.ts
import { randomUUID } from "node:crypto";
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import type { Request, Response } from "express";

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const requestId = http.getRequest<Request>().header("x-request-id") ?? randomUUID();
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) this.logger.error({ requestId, exception });

    const body = exception instanceof HttpException && status < 500 ? exception.getResponse() : null;
    const raw: unknown = typeof body === "object" && body && "message" in body ? body.message : body;
    const details: unknown[] = Array.isArray(raw) ? raw : [];
    const message = typeof raw === "string" ? raw : status < 500 ? "Invalid request" : "Something went wrong";
    const error = { code: HttpStatus[status] ?? "ERROR", message, details, requestId };

    const response = http.getResponse<Response>();
    response.status(status).json({ success: false, error });
  }
}
```

## Auth

- JWT bearer tokens on every protected route through a global guard: short-lived access token, rotated refresh token.

## Working style

- Never start, install or provision a database. The user provides a running one; ask for the connection URL if it is not configured.
- Ship tests with every change.
- If a request conflicts with these rules, say so briefly and offer the alternative that fits.
