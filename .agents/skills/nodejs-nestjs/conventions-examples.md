# Code in the conventions layout

Companion to `conventions.md`. One module, end to end. Generate the files with the commands there, then fill them in.

The DTO (`orders/dto/create-order.dto.ts`), `common/` and `AppModule` are the same as in `references/project-structure.md`.

```ts
// src/orders/order.model.ts
import type { CreateOrderDto } from "./dto/create-order.dto.js";

// Replace with the database model (Mongoose schema or Drizzle table).
export interface Order extends CreateOrderDto {
  id: string;
}
```

```ts
// src/orders/orders.methods.ts
import { randomUUID } from "node:crypto";
import { Injectable, NotFoundException } from "@nestjs/common";
import { type PageQuery, Paginated } from "../common/pagination.js";
import type { CreateOrderDto } from "./dto/create-order.dto.js";
import type { Order } from "./order.model.js";

// The owner stays on the server.
const toOrder = ({ id, productId, quantity }: Order): Order => ({ id, productId, quantity });

@Injectable()
export class OrdersMethods {
  // Replace with the model injected through the constructor.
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
import { OrdersMethods } from "./orders.methods.js";

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersMethods) {}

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
import { OrdersMethods } from "./orders.methods.js";

@Module({
  controllers: [OrdersController],
  providers: [OrdersMethods],
})
export class OrdersModule {}
```

```ts
// src/orders/orders.controller.spec.ts
import { Test } from "@nestjs/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrdersController } from "./orders.controller.js";
import { OrdersMethods } from "./orders.methods.js";

describe("OrdersController", () => {
  const methods = { create: vi.fn(), findAll: vi.fn(), findOne: vi.fn() };
  let controller: OrdersController;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [{ provide: OrdersMethods, useValue: methods }],
    }).compile();
    controller = moduleRef.get(OrdersController);
  });

  it("passes the page and the caller on to the methods", () => {
    controller.findAll({ page: 2, limit: 10 }, "user-1");

    expect(methods.findAll).toHaveBeenCalledWith({ page: 2, limit: 10 }, "user-1");
  });
});
```
