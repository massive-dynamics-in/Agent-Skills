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
├── common/            # guards, filters, interceptors, pipes shared by modules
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

  findOne(id: string): Order {
    const order = this.orders.get(id);
    if (!order) throw new NotFoundException("Order not found");
    return order;
  }
}
```

```ts
// src/orders/orders.controller.ts
import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { z } from "zod";
import { createOrderSchema, type CreateOrderDto } from "./dto/create-order.dto.js";
import { OrdersService } from "./orders.service.js";

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  create(@Body({ schema: createOrderSchema }) dto: CreateOrderDto) {
    return this.orders.create(dto);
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

The `schema` option does nothing without the pipe. Add the `imports` and `providers` entries to the generated `AppModule`; keep whatever else it already exports, since `main.ts` may use it:

```ts
// src/app.module.ts
import { Module, StandardSchemaValidationPipe } from "@nestjs/common";
import { APP_PIPE } from "@nestjs/core";
import { OrdersModule } from "./orders/orders.module.js";

@Module({
  imports: [OrdersModule],
  providers: [{ provide: APP_PIPE, useValue: new StandardSchemaValidationPipe() }],
})
export class AppModule {}
```

## NestJS 11 and earlier

Use a DTO class with `class-validator` decorators and a global `new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.
