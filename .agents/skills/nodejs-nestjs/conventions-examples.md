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

@Injectable()
export class OrdersMethods {
  // Replace with the model injected through the constructor.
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
import { OrdersMethods } from "./orders.methods.js";

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersMethods) {}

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

  it("passes the page on to the methods", () => {
    controller.findAll({ page: 2, limit: 10 });

    expect(methods.findAll).toHaveBeenCalledWith({ page: 2, limit: 10 });
  });
});
```
