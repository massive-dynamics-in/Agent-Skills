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

Throw `NotFoundException`, `ConflictException`, `ForbiddenException` and so on; `ApiExceptionFilter` (`references/project-structure.md`) sends them in the `api-design` shape. For non-HTTP contexts, throw domain errors and map them in a filter. Never leak internal messages.

## Security

- Global authentication guard; mark public routes explicitly with a `@Public()` decorator.
- `@nestjs/throttler` for rate limiting, `helmet`, a CORS allowlist, body size limits.
- Object-level checks belong in the service.

## Auth guard

```bash
npm install jose @nestjs/config
```

```ts
// src/common/public.decorator.ts
import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC = "isPublic";
export const Public = () => SetMetadata(IS_PUBLIC, true);
```

```ts
// src/common/jwt-auth.guard.ts
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { jwtVerify } from "jose";
import { IS_PUBLIC } from "./public.decorator.js";

export const JWT_SECRET = Symbol("JWT_SECRET");
export type AuthRequest = Request & { userId?: string };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(JWT_SECRET) private readonly secret: Uint8Array,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthRequest>();
    const [scheme, token] = request.headers.authorization?.split(" ") ?? [];
    if (scheme !== "Bearer" || !token) throw new UnauthorizedException("Sign in required");

    try {
      const { payload } = await jwtVerify(token, this.secret, { algorithms: ["HS256"] });
      if (!payload.sub) throw new Error("Token has no subject");
      request.userId = payload.sub;
    } catch {
      throw new UnauthorizedException("Invalid or expired token");
    }
    return true;
  }
}
```

Register them as providers in `AppModule`:

```ts
ConfigModule.forRoot({ isGlobal: true }),   // in imports

{
  provide: JWT_SECRET,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => new TextEncoder().encode(config.getOrThrow<string>("JWT_SECRET")),
},
{ provide: APP_GUARD, useClass: JwtAuthGuard },
```

Every route then needs a token unless marked `@Public()`, including the generated `/` and any health check. For signup, hashing and refresh token rotation, follow the `security` skill if present.

## Outbound calls

Call other services with axios through `@nestjs/axios`, so the client is injected and easy to replace in tests. Register it in the module that uses it, with a base URL from configuration and a timeout.

```bash
npm install @nestjs/axios axios
```

```ts
// src/rates/rates.service.ts
import { HttpService } from "@nestjs/axios";
import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { firstValueFrom } from "rxjs";

export interface Rate {
  code: string;
  value: number;
}

@Injectable()
export class RatesService {
  constructor(private readonly http: HttpService) {}

  async getRate(code: string): Promise<Rate> {
    try {
      const request = this.http.get<Rate>(`/rates/${encodeURIComponent(code)}`);
      return (await firstValueFrom(request)).data;
    } catch {
      throw new ServiceUnavailableException("Rate service is unavailable");
    }
  }
}
```

```ts
// src/rates/rates.module.ts
import { HttpModule } from "@nestjs/axios";
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RatesService } from "./rates.service.js";

@Module({
  imports: [
    HttpModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({ baseURL: config.getOrThrow<string>("RATES_URL"), timeout: 5000 }),
    }),
  ],
  providers: [RatesService],
  exports: [RatesService],
})
export class RatesModule {}
```

```ts
// src/rates/rates.service.spec.ts
import { HttpService } from "@nestjs/axios";
import { ServiceUnavailableException } from "@nestjs/common";
import { of, throwError } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import { RatesService } from "./rates.service.js";

describe("RatesService", () => {
  const get = vi.fn();
  const service = new RatesService({ get } as unknown as HttpService);

  it("returns the rate", async () => {
    get.mockReturnValue(of({ data: { code: "EUR", value: 1 } }));

    await expect(service.getRate("EUR")).resolves.toEqual({ code: "EUR", value: 1 });
  });

  it("hides the other service's failure", async () => {
    get.mockReturnValue(throwError(() => new Error("connect ECONNREFUSED")));

    await expect(service.getRate("EUR")).rejects.toThrow(ServiceUnavailableException);
  });
});
```

## Operations

`app.enableShutdownHooks()`, health checks with `@nestjs/terminus`, structured logs with a request id, OpenAPI with `@nestjs/swagger`, queues with `@nestjs/bullmq`.
