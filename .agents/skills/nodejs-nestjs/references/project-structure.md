# NestJS project structure

```bash
npx @nestjs/cli@latest new my-api
cd my-api
npm install zod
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
├── common/            # envelope, error filter, validation pipe, guards shared by modules
├── config/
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
    const requestId = http.getRequest<Request>().header("x-request-id") ?? randomUUID();
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) this.logger.error({ requestId, exception });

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

    http.getResponse<Response>().status(status).json({ success: false, error });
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

## Validation with a schema (NestJS 12)

```ts
// src/orders/dto/create-order.dto.ts
import { z } from "zod";

export const createOrderSchema = z.strictObject({
  productId: z.uuid(),
  quantity: z.number().int().positive().max(100),
});

export type CreateOrderDto = z.infer<typeof createOrderSchema>;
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

@Injectable()
export class OrdersService {
  // Replace with a repository or model injected through the constructor.
  private readonly orders = new Map<string, Order>();

  create(dto: CreateOrderDto): Order {
    const order = { id: randomUUID(), ...dto };
    this.orders.set(order.id, order);
    return order;
  }

  /** Newest first. Let the database sort, skip and limit. */
  findAll({ page, limit }: PageQuery): Paginated<Order> {
    const all = [...this.orders.values()].reverse();
    const start = (page - 1) * limit;
    return new Paginated(all.slice(start, start + limit), { page, limit, total: all.length });
  }

  findOne(id: string): Order {
    const order = this.orders.get(id);
    if (!order) throw new NotFoundException("Order not found");
    return order;
  }
}
```

```ts
// src/orders/orders.controller.ts
import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { type PageQuery, pageQuerySchema } from "../common/pagination.js";
import { createOrderSchema, type CreateOrderDto } from "./dto/create-order.dto.js";
import { OrdersService } from "./orders.service.js";

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  create(@Body({ schema: createOrderSchema }) dto: CreateOrderDto) {
    return this.orders.create(dto);
  }

  @Get()
  findAll(@Query({ schema: pageQuerySchema }) query: PageQuery) {
    return this.orders.findAll(query);
  }

  @Get(":id")
  findOne(@Param("id", { schema: z.uuid() }) id: string) {
    return this.orders.findOne(id);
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
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { ApiExceptionFilter } from "./common/api-exception.filter.js";
import { EnvelopeInterceptor } from "./common/envelope.interceptor.js";
import { validationPipe } from "./common/validation.pipe.js";
import { OrdersModule } from "./orders/orders.module.js";

@Module({
  imports: [OrdersModule],
  providers: [
    { provide: APP_PIPE, useValue: validationPipe },
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
})
export class AppModule {}
```

## NestJS 11 and earlier

Use a DTO class with `class-validator` decorators and a global `new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, errorHttpStatusCode: 422 })`.
