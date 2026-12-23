# Code in the conventions layout

Companion to `conventions.md`. One module, end to end. Generate the files with the commands there, then fill them in.

The DTO (`orders/dto/create-order.dto.ts`) and the global validation pipe are the same as in `references/project-structure.md`.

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
import { OrdersMethods } from "./orders.methods.js";

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersMethods) {}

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
import { OrdersMethods } from "./orders.methods.js";

@Module({
  controllers: [OrdersController],
  providers: [OrdersMethods],
})
export class OrdersModule {}
```
