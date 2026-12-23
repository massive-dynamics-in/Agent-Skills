# Testing NestJS

ESM projects (NestJS 12) use Vitest (`vi.fn()`); CommonJS projects use Jest (`jest.fn()`). Use what the project has.

## Unit test with a replaced dependency

```ts
// src/orders/orders.controller.spec.ts
import { Test } from "@nestjs/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrdersController } from "./orders.controller.js";
import { OrdersService } from "./orders.service.js";

describe("OrdersController", () => {
  const service = { create: vi.fn(), findAll: vi.fn(), findOne: vi.fn() };
  let controller: OrdersController;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [{ provide: OrdersService, useValue: service }],
    }).compile();
    controller = moduleRef.get(OrdersController);
  });

  it("returns the order from the service", () => {
    service.findOne.mockReturnValue({ id: "1" });

    expect(controller.findOne("1")).toEqual({ id: "1" });
    expect(service.findOne).toHaveBeenCalledWith("1");
  });
});
```

Services with no framework needs can be constructed directly: `new OrdersService(fakeRepo)`.

## E2E test

```ts
// test/orders.e2e-spec.ts
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, it } from "vitest";
import { AppModule } from "../src/app.module.js";

describe("orders (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(() => app.close());

  const server = () => request(app.getHttpServer());
  const order = { productId: "3f1c9e0a-8b7d-4c5e-9a2b-1d6f0e4c7a11", quantity: 1 };

  it("rejects an invalid body with 422", async () => {
    const res = await server().post("/orders").send({}).expect(422);

    expect(res.body).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
  });

  it("creates orders and lists them by page", async () => {
    await server().post("/orders").send(order).expect(201);
    await server().post("/orders").send({ ...order, quantity: 2 }).expect(201);

    const res = await server().get("/orders?page=2&limit=1").expect(200);

    expect(res.body).toMatchObject({ success: true, data: [{ quantity: 1 }] });
    expect(res.body.meta).toEqual({ page: 2, limit: 1, total: 2 });
  });

  it("caps the page size", () => server().get("/orders?limit=101").expect(422));

  it("answers malformed JSON with 400", async () => {
    const res = await server().post("/orders").set("content-type", "application/json").send("{").expect(400);

    expect(res.body).toMatchObject({ success: false, error: { code: "BAD_REQUEST" } });
  });
});
```

- Once the auth guard is registered, send a token or mark the route `@Public()`.
- Global setup applied in `main.ts` (prefix, versioning) is not applied here; share it through a `configureApp(app)` function.
- Replace external services with `overrideProvider(...).useValue(...)`; override guards with `overrideGuard` only when the test is not about access control.
