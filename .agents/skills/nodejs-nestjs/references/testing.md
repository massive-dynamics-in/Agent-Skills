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

  it("asks the service for the caller's order", () => {
    service.findOne.mockReturnValue({ id: "1" });

    expect(controller.findOne("1", "user-1")).toEqual({ id: "1" });
    expect(service.findOne).toHaveBeenCalledWith("1", "user-1");
  });
});
```

Services with no framework needs can be constructed directly: `new OrdersService(fakeRepo)`.

## E2E test

```ts
// test/orders.e2e-spec.ts
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { configureApp } from "../src/common/configure-app.js";

const secret = "test-secret-that-is-at-least-32-bytes";
const bearer = { type: "bearer" } as const;
const tokenForNewUser = () =>
  new SignJWT()
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(randomUUID())
    .setExpirationTime("5m")
    .sign(new TextEncoder().encode(secret));

describe("orders (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    vi.stubEnv("JWT_SECRET", secret);
    // Imported after the stub: the settings are validated when the module loads.
    const { AppModule } = await import("../src/app.module.js");
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(() => app.close());

  const server = () => request(app.getHttpServer());
  const order = { productId: "3f1c9e0a-8b7d-4c5e-9a2b-1d6f0e4c7a11", quantity: 1 };
  const create = (token: string, body: object) => server().post("/api/v1/orders").auth(token, bearer).send(body);

  it("requires a token", () => server().post("/api/v1/orders").send(order).expect(401));

  it("rejects an invalid body with 422", async () => {
    const res = await create(await tokenForNewUser(), {}).expect(422);

    expect(res.body).toMatchObject({ success: false, error: { code: "VALIDATION_FAILED" } });
  });

  it("lists the caller's orders by page", async () => {
    const [owner, other] = [await tokenForNewUser(), await tokenForNewUser()];
    await create(owner, order).expect(201);
    await create(owner, { ...order, quantity: 2 }).expect(201);

    const res = await server().get("/api/v1/orders?page=2&limit=1").auth(owner, bearer).expect(200);
    const others = await server().get("/api/v1/orders").auth(other, bearer).expect(200);

    expect(res.body).toMatchObject({ success: true, data: [{ quantity: 1 }] });
    expect(res.body.meta).toEqual({ page: 2, limit: 1, total: 2 });
    expect(others.body.meta).toMatchObject({ total: 0 });
  });

  it("returns an order to its owner only", async () => {
    const [owner, other] = [await tokenForNewUser(), await tokenForNewUser()];
    const created = await create(owner, order).expect(201);
    const { id } = created.body.data as { id: string };

    await server().get(`/api/v1/orders/${id}`).auth(owner, bearer).expect(200);
    await server().get(`/api/v1/orders/${id}`).auth(other, bearer).expect(404);
  });

  it("caps the page size", async () => {
    await server().get("/api/v1/orders?limit=101").auth(await tokenForNewUser(), bearer).expect(422);
  });

  it("answers malformed JSON with 400 and an id that can be traced", async () => {
    const res = await server().post("/api/v1/orders").set("content-type", "application/json").send("{").expect(400);

    expect(res.body).toMatchObject({ success: false, error: { code: "BAD_REQUEST" } });
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
  });

  it("documents its routes and reports readiness", async () => {
    const res = await server().get("/openapi.json").expect(200);
    const { paths } = res.body as { paths: Record<string, unknown> };

    expect(Object.keys(paths)).toEqual(expect.arrayContaining(["/api/v1/orders/{id}", "/health", "/ready"]));
    await server().get("/docs").expect(200);
    await server().get("/ready").expect(200);
  });
});
```

- The auth guard is global: send a token or mark the route `@Public()`.
- What `main.ts` sets on the app is not applied here, so call `configureApp(app)`, as above.
- Replace external services with `overrideProvider(...).useValue(...)`; override guards with `overrideGuard` only when the test is not about access control.
