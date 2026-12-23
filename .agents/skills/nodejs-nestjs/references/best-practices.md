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

Use `@nestjs/config`, validate the environment at startup (`src/config/env.ts` in `references/project-structure.md`) and inject `ConfigService`. No `process.env` in feature code.

## Database

Prefer the first-party module for the chosen store (`@nestjs/mongoose`, `@nestjs/drizzle`, `@nestjs/typeorm`). Keep queries in a repository or the service, never in controllers. Also follow the `mongodb` or `postgresql` skill if present.

## Errors

Throw `NotFoundException`, `ConflictException`, `ForbiddenException` and so on; `ApiExceptionFilter` (`references/project-structure.md`) sends them in the `api-design` shape. For non-HTTP contexts, throw domain errors and map them in a filter. Never leak internal messages.

## Security

- Global authentication guard; mark public routes explicitly with a `@Public()` decorator.
- `helmet`, the CORS allowlist and the body limit are set up in `references/project-structure.md`; rate limit the auth routes with `@nestjs/throttler` (`references/auth.md`).
- Object-level checks belong in the service.
- The guard, `@Public()` and `@CurrentUserId()` are in `references/project-structure.md`; signup, login and refresh in `references/auth.md`.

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

Shutdown hooks, `/health`, `/ready` and the OpenAPI document are set up in `references/project-structure.md`; give `/ready` an indicator for each dependency. Also add structured logs with a request id, and use `@nestjs/bullmq` for queues.
