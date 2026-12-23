# Testing Express APIs (Vitest + Supertest)

Supertest drives `app` directly; no port is opened. See the `nodejs` skill for Vitest config.

```ts
// tests/integration/orders.test.ts
import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";

const secret = new TextEncoder().encode(env.JWT_SECRET);
const tokenFor = (userId: string) =>
  new SignJWT().setProtectedHeader({ alg: "HS256" }).setSubject(userId).setExpirationTime("5m").sign(secret);
const bearer = { type: "bearer" } as const;
const valid = { title: "Desk" };

async function createOrder(token: string) {
  const res = await request(app).post("/api/v1/orders").auth(token, bearer).send(valid).expect(201);
  expect(res.body).toMatchObject({ success: true, data: valid, meta: {} });
  return (res.body.data as { id: string }).id;
}

describe("orders", () => {
  it("requires a token", async () => {
    await request(app).post("/api/v1/orders").send(valid).expect(401);
  });

  it("returns an order to its owner only", async () => {
    const [owner, other] = [await tokenFor(randomUUID()), await tokenFor(randomUUID())];
    const id = await createOrder(owner);

    await request(app).get(`/api/v1/orders/${id}`).auth(owner, bearer).expect(200);
    await request(app).get(`/api/v1/orders/${id}`).auth(other, bearer).expect(404);
  });

  it.each([
    ["missing title", {}],
    ["unknown field", { ...valid, ownerId: "someone" }],
  ])("returns 422 for %s", async (_label, body) => {
    await request(app).post("/api/v1/orders").auth(await tokenFor(randomUUID()), bearer).send(body).expect(422);
  });

  it("returns 400 for malformed JSON", async () => {
    await request(app).post("/api/v1/orders").set("content-type", "application/json").send("{").expect(400);
  });
});

describe("request id", () => {
  it("is the same in the error body and the response header", async () => {
    const res = await request(app).get("/api/v1/nope").expect(404);

    expect(res.body).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
  });

  it("keeps a plain id from the caller and replaces anything else", async () => {
    const kept = await request(app).get("/api/v1/nope").set("x-request-id", "trace-123");
    const replaced = await request(app).get("/api/v1/nope").set("x-request-id", "not a token!");

    expect(kept.body.error.requestId).toBe("trace-123");
    expect(replaced.body.error.requestId).not.toBe("not a token!");
  });
});
```

```ts
// tests/integration/products.test.ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../../src/app.js";

describe("GET /api/v1/products", () => {
  it("returns one page and the total", async () => {
    const res = await request(app).get("/api/v1/products?page=2&limit=2").expect(200);

    expect(res.body.meta).toEqual({ page: 2, limit: 2, total: 3 });
    expect(res.body.data).toHaveLength(1);
  });

  it("starts at the first page", async () => {
    const res = await request(app).get("/api/v1/products").expect(200);

    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 3 });
  });

  it("caps the page size", async () => {
    const res = await request(app).get("/api/v1/products?limit=101").expect(422);

    expect(res.body.error.details).toMatchObject([{ field: "limit" }]);
  });
});
```

## Coverage per endpoint

- success and response shape
- each validation rule that matters
- 401 without a token, 403 for another user's record
- 404 and 409
- a dependency failure returns 500 without leaking details

For database-backed routes, use a dedicated test database and clean up only what the tests own.

## Documentation and readiness

```ts
// tests/integration/openapi.test.ts
import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { openApiDocument } from "../../src/schemas/openapi.js";

describe("API documentation", () => {
  it("is served with its viewer", async () => {
    const res = await request(app).get("/openapi.json").expect(200);

    expect(res.body).toMatchObject({ openapi: "3.1.0" });
    await request(app).get("/docs/").expect(200);
  });

  it("lists only routes that exist", async () => {
    for (const [path, item] of Object.entries(openApiDocument.paths ?? {})) {
      for (const method of Object.keys(item) as ("get" | "post" | "put" | "patch" | "delete")[]) {
        const res = await request(app)[method](path.replace(/\{\w+\}/g, randomUUID()));
        const { error } = res.body as { error?: { message: string } };

        expect.soft(error?.message, `${method} ${path}`).not.toBe("Route not found");
      }
    }
  });
});
```

```ts
// tests/integration/ready.test.ts
import request from "supertest";
import { afterEach, describe, it } from "vitest";
import { app } from "../../src/app.js";
import { readinessChecks } from "../../src/utils/readiness.js";

describe("GET /ready", () => {
  afterEach(() => readinessChecks.clear());

  it("is ready when every dependency answers", async () => {
    readinessChecks.set("database", async () => {});

    await request(app).get("/ready").expect(200, { status: "ok", failed: [] });
  });

  it("names what cannot be reached", async () => {
    readinessChecks.set("database", () => Promise.reject(new Error("no route")));

    await request(app).get("/ready").expect(503, { status: "unavailable", failed: ["database"] });
  });
});
```
