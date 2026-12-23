# Testing Express APIs (Vitest + Supertest)

Supertest drives `app` directly; no port is opened. See the `nodejs` skill for Vitest config.

```ts
// tests/integration/users.test.ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../../src/app.js";

const valid = { name: "Ada", email: "ada@example.com" };

describe("POST /api/v1/users", () => {
  it("creates a user and returns it", async () => {
    const res = await request(app).post("/api/v1/users").send(valid).expect(201);

    expect(res.body).toMatchObject({ success: true, data: valid, meta: {} });
    await request(app).get(`/api/v1/users/${res.body.data.id}`).expect(200);
  });

  it("rejects a duplicate email with 409", async () => {
    const user = { ...valid, email: "dup@example.com" };
    await request(app).post("/api/v1/users").send(user).expect(201);
    const res = await request(app).post("/api/v1/users").send(user).expect(409);

    expect(res.body.error.code).toBe("CONFLICT");
  });

  it.each([
    ["missing email", { name: "Ada" }],
    ["unknown field", { ...valid, role: "admin" }],
  ])("returns 422 for %s", async (_label, body) => {
    await request(app).post("/api/v1/users").send(body).expect(422);
  });

  it("returns 400 for malformed JSON", async () => {
    await request(app).post("/api/v1/users").set("content-type", "application/json").send("{").expect(400);
  });
});

describe("GET /api/v1/users/:id", () => {
  it("returns 404 for an unknown id", async () => {
    const res = await request(app).get("/api/v1/users/00000000-0000-4000-8000-000000000000").expect(404);

    expect(res.body).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    expect(res.body.error.requestId).toBeDefined();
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
