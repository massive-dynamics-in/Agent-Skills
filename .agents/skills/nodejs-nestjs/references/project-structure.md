# NestJS project structure

```bash
npx @nestjs/cli@latest new my-api
cd my-api
npm pkg set scarfSettings.enabled=false --json   # no install analytics from swagger-ui
npm install zod jose @nestjs/config helmet cookie-parser @nestjs/swagger @nestjs/terminus
npm install -D @types/cookie-parser
npm pkg set scripts.typecheck="tsc --noEmit -p tsconfig.json"
echo 24 > .nvmrc
npx nest g resource orders
```

## Commit hook

Set up husky and lint-staged (the `typescript` skill's `references/git-hooks.md`). A NestJS 12 project comes with Oxlint and Prettier:

```json
{
  "lint-staged": {
    "*.ts": ["oxlint --type-aware --fix", "prettier --write"],
    "*.{json,md,yml,yaml}": "prettier --write"
  }
}
```

Older projects use ESLint: `eslint --fix --no-warn-ignored`.

## Import boundaries

Add to `.oxlintrc.json`, keeping what is there, so business logic cannot depend on controllers:

```json
{
  "overrides": [
    {
      "files": ["src/**/*.service.ts", "src/**/*.methods.ts"],
      "rules": {
        "no-restricted-imports": ["error", { "patterns": ["**/*.controller.js"] }]
      }
    }
  ]
}
```

## Layout

```
src/
├── main.ts
├── app.module.ts
├── common/            # app setup, API docs, envelope, error filter, validation pipe, auth guard
├── config/            # env schema
├── health/            # public /health and /ready
└── orders/
    ├── orders.module.ts
    ├── orders.controller.ts
    ├── orders.service.ts
    ├── orders.service.spec.ts
    ├── dto/create-order.dto.ts
    └── entities/order.entity.ts   # database entity, when the module stores data
test/                  # e2e specs
```

These are the names `nest g resource` generates. Inside a module the flow is controller -> service -> data access, and a module uses another only through what it exports.

The CLI may include optional integrations (for example an observability module). Remove what the project does not want.

## App setup

Settings are validated at startup, so a missing or weak one stops the app with a message.

```ts
// src/config/env.ts
import { z } from "zod";

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  JWT_SECRET: z.string().min(32),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:5173")
    .transform((value) => value.split(",").map((origin) => origin.trim())),
});
```

```ts
// src/common/configure-app.ts
import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { setupDocs } from "./api-docs.js";

/** Everything set on the app itself. `main.ts` and the e2e tests both call it. */
export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService);
  app.setGlobalPrefix("api/v1", { exclude: ["health", "ready"] });
  app.use(helmet(), cookieParser());
  app.enableCors({ origin: config.getOrThrow<string[]>("CORS_ORIGINS"), credentials: true });
  // The API documentation is for people building against it, not for the public internet.
  if (config.get("NODE_ENV") !== "production") setupDocs(app);
}
```

In the generated `main.ts`, keep what is there and add before `app.listen`:

```ts
// in main.ts
configureApp(app);
app.enableShutdownHooks();
```

The request body limit is 100 kB by default. Behind a proxy, set `trust proxy` to the number of proxies on the underlying Express app, never `true`.

```ts
// src/health/health.controller.ts
import { Controller, Get } from "@nestjs/common";
import { HealthCheck, HealthCheckService } from "@nestjs/terminus";
import { Public } from "../common/public.decorator.js";

@Public()
@Controller()
export class HealthController {
  constructor(private readonly health: HealthCheckService) {}

  /** The process is up. */
  @Get("health")
  check() {
    return { status: "ok" };
  }

  /** Ready for traffic: give one indicator per dependency, such as `() => this.database.pingCheck("database")`. */
  @Get("ready")
  @HealthCheck({ swaggerDocumentation: false }) // the envelope filter writes the 503, not Terminus
  ready() {
    return this.health.check([]);
  }
}
```

## API documentation

`/openapi.json` and `/docs` come from the controllers. Request shapes are read from the `schema` of `@Body`, `@Query` and `@Param`; declare each response with `@ApiSuccess`.

```ts
// src/common/api-docs.ts
import type { INestApplication } from "@nestjs/common";
import { ApiResponse, DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { z } from "zod";

const errorSchema = z.object({
  success: z.literal(false),
  error: z.object({ code: z.string(), message: z.string(), details: z.array(z.unknown()), requestId: z.string() }),
});

/** A success response in the shared envelope. */
export const ApiSuccess = (status: number, data: z.ZodType, meta: z.ZodType = z.object({})) =>
  ApiResponse({ status, standardSchema: z.object({ success: z.literal(true), data, meta }) });

export function setupDocs(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle("API")
    .setVersion("1.0.0")
    .addBearerAuth()
    .addSecurityRequirements("bearer")
    .addGlobalResponse({ status: "default", description: "Error", standardSchema: errorSchema })
    .build();
  SwaggerModule.setup("docs", app, () => SwaggerModule.createDocument(app, config), {
    jsonDocumentUrl: "openapi.json",
  });
}
```

## Response shape

Every response follows the `api-design` shapes. These files in `common/` provide it, registered once in `AppModule` below.

```ts
// src/common/pagination.ts
import { z } from "zod";

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;
export const pageMetaSchema = z.object({ page: z.number().int(), limit: z.number().int(), total: z.number().int() });

/** Return this from a list handler. The envelope interceptor fills `meta` from it. */
export class Paginated<T> {
  constructor(
    readonly items: T[],
    readonly meta: { page: number; limit: number; total: number },
  ) {}
}
```

```ts
// src/common/envelope.interceptor.ts
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from "@nestjs/common";
import { map, type Observable } from "rxjs";
import { Paginated } from "./pagination.js";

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

interface ErrorBody {
  code?: string;
  message?: string | string[];
  details?: unknown[];
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const status = exception instanceof HttpException ? exception.getStatus() : 500;

    const incoming = request.header("x-request-id") ?? "";
    const requestId = /^[\w-]{1,128}$/.test(incoming) ? incoming : randomUUID();
    response.setHeader("x-request-id", requestId);
    // The same id goes to the log, so a reported error can be found there.
    const line = `${request.method} ${request.path} -> ${status} request_id=${requestId}`;
    if (status >= 500) this.logger.error(line, exception instanceof Error ? exception.stack : String(exception));
    else this.logger.warn(line);

    // Internal messages are never sent to the client.
    const body = exception instanceof HttpException && status < 500 ? exception.getResponse() : "";
    const sent: ErrorBody = typeof body === "string" ? { message: body } : body;
    const list = Array.isArray(sent.message) ? sent.message : undefined;
    const text = typeof sent.message === "string" && sent.message ? sent.message : "Invalid request";
    const error = {
      code: sent.code ?? HttpStatus[status] ?? "ERROR",
      message: status >= 500 ? "Something went wrong" : text,
      details: sent.details ?? list ?? [],
      requestId,
    };

    response.status(status).json({ success: false, error });
  }
}
```

```ts
// src/common/validation.pipe.ts
import { StandardSchemaValidationPipe, UnprocessableEntityException } from "@nestjs/common";

export const validationPipe = new StandardSchemaValidationPipe({
  exceptionFactory: (issues) =>
    new UnprocessableEntityException({
      code: "VALIDATION_FAILED",
      message: "Invalid request",
      details: issues.map(({ path = [], message }) => ({
        field: path.map((part) => String(typeof part === "object" ? part.key : part)).join("."),
        message,
      })),
    }),
});
```

## Authentication

A global guard, so every route needs a token unless marked `@Public()`, as the health check is. Signup, login and refresh tokens are in `references/auth.md`.

```ts
// src/common/public.decorator.ts
import { applyDecorators, SetMetadata } from "@nestjs/common";
import { ApiSecurity } from "@nestjs/swagger";

export const IS_PUBLIC = "isPublic";
/** Skips the guard, and says so in the API documentation. */
export const Public = () => applyDecorators(SetMetadata(IS_PUBLIC, true), ApiSecurity({}));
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
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { jwtVerify } from "jose";
import { IS_PUBLIC } from "./public.decorator.js";

export const JWT_SECRET = Symbol("JWT_SECRET");
/** List it in the providers of each module that signs or checks tokens. */
export const jwtSecretProvider = {
  provide: JWT_SECRET,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => new TextEncoder().encode(config.getOrThrow<string>("JWT_SECRET")),
};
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

```ts
// src/common/current-user.decorator.ts
import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { AuthRequest } from "./jwt-auth.guard.js";

/** The signed-in user's id, set by `JwtAuthGuard`. Not for `@Public()` routes. */
export const CurrentUserId = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<AuthRequest>().userId,
);
```

## Validation with a schema (NestJS 12)

```ts
// src/common/id.ts
import { z } from "zod";

/** A record id. UUIDs here; with MongoDB use the ObjectId `idSchema` of the `mongodb` skill instead. */
export const idSchema = z.uuid();
```

```ts
// src/orders/dto/create-order.dto.ts
import { z } from "zod";
import { idSchema } from "../../common/id.js";

export const createOrderSchema = z.strictObject({
  productId: idSchema,
  quantity: z.number().int().positive().max(100),
});

export type CreateOrderDto = z.infer<typeof createOrderSchema>;
```

```ts
// src/orders/dto/order.dto.ts
import { z } from "zod";
import { idSchema } from "../../common/id.js";

/** What the API returns, for its documentation. */
export const orderSchema = z.object({ id: idSchema, productId: idSchema, quantity: z.number().int() });
```

```ts
// src/orders/orders.service.ts
import { randomUUID } from "node:crypto";
import { Injectable, NotFoundException } from "@nestjs/common";
import { type PageQuery, Paginated } from "../common/pagination.js";
import type { CreateOrderDto } from "./dto/create-order.dto.js";

export interface Order extends CreateOrderDto {
  id: string;
}

// The owner stays on the server.
const toOrder = ({ id, productId, quantity }: Order): Order => ({ id, productId, quantity });

@Injectable()
export class OrdersService {
  // Replace with a repository or model injected through the constructor.
  private readonly orders = new Map<string, Order & { ownerId: string }>();

  create(dto: CreateOrderDto, ownerId: string): Order {
    const order = { id: randomUUID(), ...dto };
    this.orders.set(order.id, { ...order, ownerId });
    return order;
  }

  /** Newest first. Let the database sort, skip and limit. */
  findAll({ page, limit }: PageQuery, ownerId: string): Paginated<Order> {
    const owned = [...this.orders.values()].filter((order) => order.ownerId === ownerId).reverse();
    const start = (page - 1) * limit;
    const items = owned.slice(start, start + limit).map(toOrder);
    return new Paginated(items, { page, limit, total: owned.length });
  }

  findOne(id: string, ownerId: string): Order {
    const order = this.orders.get(id);
    // Someone else's order is reported as missing, so ids reveal nothing.
    if (!order || order.ownerId !== ownerId) throw new NotFoundException("Order not found");
    return toOrder(order);
  }
}
```

```ts
// src/orders/orders.controller.ts
import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { ApiSuccess } from "../common/api-docs.js";
import { CurrentUserId } from "../common/current-user.decorator.js";
import { idSchema } from "../common/id.js";
import { type PageQuery, pageMetaSchema, pageQuerySchema } from "../common/pagination.js";
import { createOrderSchema, type CreateOrderDto } from "./dto/create-order.dto.js";
import { orderSchema } from "./dto/order.dto.js";
import { OrdersService } from "./orders.service.js";

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @ApiSuccess(201, orderSchema)
  create(@Body({ schema: createOrderSchema }) dto: CreateOrderDto, @CurrentUserId() userId: string) {
    return this.orders.create(dto, userId);
  }

  @Get()
  @ApiSuccess(200, z.array(orderSchema), pageMetaSchema)
  findAll(@Query({ schema: pageQuerySchema }) query: PageQuery, @CurrentUserId() userId: string) {
    return this.orders.findAll(query, userId);
  }

  @Get(":id")
  @ApiSuccess(200, orderSchema)
  findOne(@Param("id", { schema: idSchema }) id: string, @CurrentUserId() userId: string) {
    return this.orders.findOne(id, userId);
  }
}
```

```ts
// src/orders/orders.module.ts
import { Module } from "@nestjs/common";
import { OrdersController } from "./orders.controller.js";
import { OrdersService } from "./orders.service.js";

@Module({
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
```

The `schema` option does nothing without the pipe. Add the `imports` and `providers` entries to the generated `AppModule`; keep whatever else it already exports, since `main.ts` may use it. Delete the starter's `app.controller.ts`, `app.service.ts`, their spec and `test/app.e2e-spec.ts`, which expect a bare string:

```ts
// src/app.module.ts
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { TerminusModule } from "@nestjs/terminus";
import { ApiExceptionFilter } from "./common/api-exception.filter.js";
import { EnvelopeInterceptor } from "./common/envelope.interceptor.js";
import { JwtAuthGuard, jwtSecretProvider } from "./common/jwt-auth.guard.js";
import { validationPipe } from "./common/validation.pipe.js";
import { envSchema } from "./config/env.js";
import { HealthController } from "./health/health.controller.js";
import { OrdersModule } from "./orders/orders.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: (raw) => envSchema.parse(raw) }),
    TerminusModule,
    OrdersModule,
  ],
  controllers: [HealthController],
  providers: [
    jwtSecretProvider,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_PIPE, useValue: validationPipe },
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
})
export class AppModule {}
```

Set `JWT_SECRET` (32 bytes or more) in `.env`, with a placeholder in `.env.example`, and `CORS_ORIGINS` to the addresses of your web apps.

## NestJS 11 and earlier

Use a DTO class with `class-validator` decorators and a global `new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, errorHttpStatusCode: 422 })`.
