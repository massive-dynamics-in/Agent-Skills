# Code in the conventions layout

Companion to `conventions.md`. Users, authentication and a paginated order list, end to end.

Take these from `references/` and the `nodejs` skill unchanged: `app.ts`, `server.ts`, `middlewares/validate.ts`, `middlewares/authenticate.ts`, `middlewares/error-handler.ts`, `utils/response.ts`, `utils/errors.ts`, `utils/logger.ts`, `utils/request-id.ts`, `utils/shutdown.ts`, `utils/readiness.ts`, `routes/docs.ts`, `schemas/api-docs.ts`, `schemas/auth-docs.ts`, `tests/integration/openapi.test.ts`, `tests/integration/ready.test.ts`, `utils/refresh-cookie.ts`, `schemas/id.ts`, `schemas/pagination.ts`, and the auth schemas in `schemas/auth.ts`.

```bash
npm pkg set scarfSettings.enabled=false --json
npm install @node-rs/argon2 jose express-rate-limit cookie-parser zod-openapi swagger-ui-express
npm install -D @types/swagger-ui-express
npm install -D @types/cookie-parser
```

## Config and utilities

```ts
// src/config/env.ts
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:5173")
    .transform((value) => value.split(",").map((origin) => origin.trim())),
  JWT_SECRET: z.string().min(32),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
```

```ts
// src/utils/tokens.ts
import { createHash, randomBytes } from "node:crypto";
import { SignJWT } from "jose";
import { env } from "../config/env.js";

export const accessSecret = new TextEncoder().encode(env.JWT_SECRET);

export const newRefreshToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function signAccessToken(userId: string) {
  return new SignJWT()
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(accessSecret);
}
```

## Models

In memory so the example runs. Replace the bodies with the database (Mongoose schema or Drizzle table), keeping the queries in this folder.

```ts
// src/models/user.ts
import { randomUUID } from "node:crypto";

export interface User {
  id: string;
  name: string;
  email: string;
  passwordHash: string | null;
}

const users = new Map<string, User>();

async function findByEmail(email: string) {
  return [...users.values()].find((user) => user.email === email);
}

export const userModel = {
  findByEmail,
  async findById(id: string) {
    return users.get(id);
  },
  /** Returns undefined when the email is taken. Back it with a unique index. */
  async create(data: Omit<User, "id">) {
    if (await findByEmail(data.email)) return undefined;
    const user = { id: randomUUID(), ...data };
    users.set(user.id, user);
    return user;
  },
};
```

```ts
// src/models/refresh-token.ts
export interface RefreshToken {
  userId: string;
  familyId: string;
  expiresAt: number;
  used: boolean;
}

const tokens = new Map<string, RefreshToken>();

export const refreshTokenModel = {
  async create(tokenHash: string, token: RefreshToken) {
    tokens.set(tokenHash, token);
  },
  /** Marks the token used and returns it as it was before, in one atomic step. */
  async use(tokenHash: string) {
    const token = tokens.get(tokenHash);
    if (token) tokens.set(tokenHash, { ...token, used: true });
    return token;
  },
  async revokeFamily(familyId: string) {
    for (const [hash, token] of tokens) if (token.familyId === familyId) tokens.delete(hash);
  },
};
```

```ts
// src/models/order.ts
import { randomUUID } from "node:crypto";

export interface Order {
  id: string;
  ownerId: string;
  title: string;
}

const orders: Order[] = [];

export const orderModel = {
  async create(data: Omit<Order, "id">) {
    const order = { id: randomUUID(), ...data };
    orders.push(order);
    return order;
  },
  /** Newest first. Let the database filter, sort, skip and limit. */
  async listByOwner(ownerId: string, skip: number, limit: number) {
    const owned = orders.filter((order) => order.ownerId === ownerId).reverse();
    return { items: owned.slice(skip, skip + limit), total: owned.length };
  },
};
```

## Schemas

`schemas/auth.ts` comes from `references/auth.md`.

```ts
// src/schemas/openapi.ts
import { z } from "zod";
import { createDocument } from "zod-openapi";
import { json, pageMetaSchema, responds, securitySchemes, signedIn } from "./api-docs.js";
import { authPaths } from "./auth-docs.js";
import { createOrderSchema, orderSchema } from "./order.js";
import { pageQuerySchema } from "./pagination.js";
import { createUserSchema, userParamsSchema, userSchema } from "./user.js";

/** The contract. It reuses the schemas that validate, so change a route and its entry together. */
export const openApiDocument = createDocument({
  openapi: "3.1.0",
  info: { title: "API", version: "1.0.0" },
  components: { securitySchemes },
  paths: {
    ...authPaths,
    "/api/v1/users": {
      post: { security: signedIn, requestBody: json(createUserSchema), responses: responds(201, userSchema) },
    },
    "/api/v1/users/{id}": {
      get: { security: signedIn, requestParams: { path: userParamsSchema }, responses: responds(200, userSchema) },
    },
    "/api/v1/orders": {
      post: { security: signedIn, requestBody: json(createOrderSchema), responses: responds(201, orderSchema) },
      get: {
        security: signedIn,
        requestParams: { query: pageQuerySchema },
        responses: responds(200, z.array(orderSchema), pageMetaSchema),
      },
    },
  },
});
```

```ts
// src/schemas/user.ts
import { z } from "zod";
import { idSchema } from "./id.js";

export const createUserSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().pipe(z.email()),
});
export const userParamsSchema = z.object({ id: idSchema });
// Users who signed up themselves have no name yet.
export const userSchema = z.object({ id: idSchema, name: z.string(), email: z.string() });

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UserParams = z.infer<typeof userParamsSchema>;
```

```ts
// src/schemas/order.ts
import { z } from "zod";

export const createOrderSchema = z.strictObject({ title: z.string().trim().min(1).max(200) });
export const orderSchema = z.object({ id: z.string(), title: z.string() });

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
```

## Methods

Business logic. Plain values in and out, never `req` or `res`.

```ts
// src/methods/user.ts
import { type User, userModel } from "../models/user.js";
import type { CreateUserInput } from "../schemas/user.js";
import { conflict, notFound } from "../utils/errors.js";

// The password hash never leaves this layer.
const toPublicUser = ({ id, name, email }: User) => ({ id, name, email });

export async function createUser(input: CreateUserInput) {
  const user = await userModel.create({ ...input, passwordHash: null });
  if (!user) throw conflict("Email already registered");
  return toPublicUser(user);
}

export async function getUser(id: string) {
  const user = await userModel.findById(id);
  if (!user) throw notFound("User not found");
  return toPublicUser(user);
}
```

```ts
// src/methods/order.ts
import { type Order, orderModel } from "../models/order.js";
import type { CreateOrderInput } from "../schemas/order.js";
import type { PageQuery } from "../schemas/pagination.js";

const toPublicOrder = ({ id, title }: Order) => ({ id, title });

export async function createOrder(input: CreateOrderInput, ownerId: string) {
  return toPublicOrder(await orderModel.create({ ...input, ownerId }));
}

export async function listOrders(ownerId: string, { page, limit }: PageQuery) {
  const { items, total } = await orderModel.listByOwner(ownerId, (page - 1) * limit, limit);
  return { items: items.map(toPublicOrder), total };
}
```

```ts
// src/methods/auth.ts
import { randomUUID } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { refreshTokenModel } from "../models/refresh-token.js";
import { userModel } from "../models/user.js";
import type { Credentials } from "../schemas/auth.js";
import { AppError, conflict } from "../utils/errors.js";
import { REFRESH_TTL_MS } from "../utils/refresh-cookie.js";
import { hashToken, newRefreshToken, signAccessToken } from "../utils/tokens.js";

const wrongCredentials = () => new AppError(401, "INVALID_CREDENTIALS", "Wrong email or password");
const invalidRefresh = () => new AppError(401, "REFRESH_INVALID", "Sign in again");

// Verified when the email is unknown, so both failures take similar time.
const dummyHash = hash(randomUUID());

async function issueTokens(userId: string, familyId: string = randomUUID()) {
  const refreshToken = newRefreshToken();
  const expiresAt = Date.now() + REFRESH_TTL_MS;
  const record = { userId, familyId, expiresAt, used: false };
  await refreshTokenModel.create(hashToken(refreshToken), record);
  return { accessToken: await signAccessToken(userId), refreshToken };
}

export async function register({ email, password }: Credentials) {
  const user = await userModel.create({ name: "", email, passwordHash: await hash(password) });
  if (!user) throw conflict("Email already registered");
  return issueTokens(user.id);
}

export async function login({ email, password }: Credentials) {
  const user = await userModel.findByEmail(email);
  const matches = await verify(user?.passwordHash ?? (await dummyHash), password);
  if (!user?.passwordHash || !matches) throw wrongCredentials();
  return issueTokens(user.id);
}

export async function refresh(token: string) {
  const record = await refreshTokenModel.use(hashToken(token));
  if (!record) throw invalidRefresh();
  if (record.used) {
    // A used token came back, so someone else may hold a copy.
    await refreshTokenModel.revokeFamily(record.familyId);
    throw invalidRefresh();
  }
  if (record.expiresAt < Date.now()) throw invalidRefresh();
  return issueTokens(record.userId, record.familyId);
}

export async function logout(token: string) {
  const record = await refreshTokenModel.use(hashToken(token));
  if (record) await refreshTokenModel.revokeFamily(record.familyId);
}
```

## Controllers

```ts
// src/controllers/user.ts
import type { Request, Response } from "express";
import * as userMethods from "../methods/user.js";
import type { CreateUserInput, UserParams } from "../schemas/user.js";
import { AppError } from "../utils/errors.js";
import { sendSuccess } from "../utils/response.js";

export async function create(_req: Request, res: Response) {
  sendSuccess(res, await userMethods.createUser(res.locals.body as CreateUserInput), 201);
}

export async function getById(_req: Request, res: Response) {
  const { id } = res.locals.params as UserParams;
  // A user may read only their own record.
  if (id !== res.locals.userId) throw new AppError(404, "NOT_FOUND", "User not found");
  sendSuccess(res, await userMethods.getUser(id));
}
```

```ts
// src/controllers/order.ts
import type { Request, Response } from "express";
import * as orderMethods from "../methods/order.js";
import type { CreateOrderInput } from "../schemas/order.js";
import type { PageQuery } from "../schemas/pagination.js";
import { sendSuccess } from "../utils/response.js";

export async function create(_req: Request, res: Response) {
  const input = res.locals.body as CreateOrderInput;
  sendSuccess(res, await orderMethods.createOrder(input, res.locals.userId as string), 201);
}

export async function list(_req: Request, res: Response) {
  const query = res.locals.query as PageQuery;
  const { items, total } = await orderMethods.listOrders(res.locals.userId as string, query);
  sendSuccess(res, items, 200, { ...query, total });
}
```

```ts
// src/controllers/auth.ts
import type { Request, Response } from "express";
import * as authMethods from "../methods/auth.js";
import type { Credentials, RefreshInput } from "../schemas/auth.js";
import { clearRefreshCookie, refreshTokenFrom, sendTokens } from "../utils/refresh-cookie.js";

// An empty token matches nothing, so a missing one gets the same 401 as a wrong one.
const token = (req: Request, res: Response) => refreshTokenFrom(req, res.locals.body as RefreshInput) ?? "";

export async function register(req: Request, res: Response) {
  sendTokens(req, res, await authMethods.register(res.locals.body as Credentials), 201);
}

export async function login(req: Request, res: Response) {
  sendTokens(req, res, await authMethods.login(res.locals.body as Credentials));
}

export async function refresh(req: Request, res: Response) {
  sendTokens(req, res, await authMethods.refresh(token(req, res)));
}

export async function logout(req: Request, res: Response) {
  await authMethods.logout(token(req, res));
  clearRefreshCookie(req, res);
  res.status(204).end();
}
```

## Routes

```ts
// src/routes/user.ts
import { Router } from "express";
import * as userController from "../controllers/user.js";
import { authenticate } from "../middlewares/authenticate.js";
import { validate } from "../middlewares/validate.js";
import { createUserSchema, userParamsSchema } from "../schemas/user.js";
import { accessSecret } from "../utils/tokens.js";

export const userRouter = Router();

userRouter.use(authenticate(accessSecret));
userRouter.post("/", validate("body", createUserSchema), userController.create);
userRouter.get("/:id", validate("params", userParamsSchema), userController.getById);
```

```ts
// src/routes/order.ts
import { Router } from "express";
import * as orderController from "../controllers/order.js";
import { authenticate } from "../middlewares/authenticate.js";
import { validate } from "../middlewares/validate.js";
import { createOrderSchema } from "../schemas/order.js";
import { pageQuerySchema } from "../schemas/pagination.js";
import { accessSecret } from "../utils/tokens.js";

export const orderRouter = Router();

orderRouter.use(authenticate(accessSecret));
orderRouter.post("/", validate("body", createOrderSchema), orderController.create);
orderRouter.get("/", validate("query", pageQuerySchema), orderController.list);
```

```ts
// src/routes/auth.ts
import cookieParser from "cookie-parser";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import * as authController from "../controllers/auth.js";
import { validate } from "../middlewares/validate.js";
import { loginSchema, refreshSchema, registerSchema } from "../schemas/auth.js";
import { AppError } from "../utils/errors.js";

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === "test" ? 1000 : 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) => next(new AppError(429, "RATE_LIMITED", "Too many requests")),
});

export const authRouter = Router();

authRouter.use(cookieParser());
authRouter.post("/register", limiter, validate("body", registerSchema), authController.register);
authRouter.post("/login", limiter, validate("body", loginSchema), authController.login);
authRouter.post("/refresh", validate("body", refreshSchema), authController.refresh);
authRouter.post("/logout", validate("body", refreshSchema), authController.logout);
```

```ts
// src/routes/index.ts
import { Router } from "express";
import { authRouter } from "./auth.js";
import { orderRouter } from "./order.js";
import { userRouter } from "./user.js";

export const apiRouter = Router();
apiRouter.use("/auth", authRouter);
apiRouter.use("/orders", orderRouter);
apiRouter.use("/users", userRouter);
```

## Tests

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      JWT_SECRET: "test-secret-that-is-at-least-32-bytes",
    },
    restoreMocks: true,
    coverage: { provider: "v8", include: ["src/**"] },
  },
});
```

```ts
// tests/integration/auth.test.ts
import { randomUUID } from "node:crypto";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.js";

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

const post = (path: string, body: object) => request(app).post(`/api/v1${path}`).send(body);

describe("auth and users", () => {
  let account: { email: string; password: string };
  let tokens: Tokens;

  beforeEach(async () => {
    account = { email: `${randomUUID()}@example.com`, password: "correct horse battery" };
    const res = await post("/auth/register", account).expect(201);
    tokens = res.body.data as Tokens;
  });

  const bearer = () => ({ type: "bearer" }) as const;

  it("requires a token for user routes", async () => {
    const res = await post("/users", { name: "Ada", email: "ada@example.com" }).expect(401);

    expect(res.body).toMatchObject({ success: false, error: { code: "TOKEN_MISSING" } });
  });

  it("creates a user and hides other people's records", async () => {
    const res = await post("/users", { name: "Ada", email: `${randomUUID()}@example.com` })
      .auth(tokens.accessToken, bearer())
      .expect(201);
    const { id } = res.body.data as { id: string };

    expect(res.body).toMatchObject({ success: true, data: { name: "Ada" } });
    expect(res.body.data).not.toHaveProperty("passwordHash");
    await request(app).get(`/api/v1/users/${id}`).auth(tokens.accessToken, bearer()).expect(404);
  });

  it("rejects a taken email and a short password", async () => {
    await post("/auth/register", account).expect(409);
    await post("/auth/register", { email: "b@example.com", password: "short" }).expect(422);
  });

  it("revokes the whole login when a refresh token is reused", async () => {
    const next = await post("/auth/refresh", { refreshToken: tokens.refreshToken }).expect(200);
    const rotated = next.body.data as Tokens;

    await post("/auth/refresh", { refreshToken: tokens.refreshToken }).expect(401);
    await post("/auth/refresh", { refreshToken: rotated.refreshToken }).expect(401);
  });

  it("cannot refresh after logout", async () => {
    await post("/auth/logout", { refreshToken: tokens.refreshToken }).expect(204);
    await post("/auth/refresh", { refreshToken: tokens.refreshToken }).expect(401);
  });

  it("keeps a browser's refresh token in a cookie that needs the header", async () => {
    const res = await post("/auth/login", account).set("x-auth-transport", "cookie").expect(200);
    const cookie = res.get("set-cookie")?.[0] ?? "";

    expect(cookie).toMatch(/^refresh_token=.+; Path=\/api\/v1\/auth; .*HttpOnly; Secure; SameSite=Strict/);
    expect(res.body.data).not.toHaveProperty("refreshToken");

    const send = () => request(app).post("/api/v1/auth/refresh").set("cookie", cookie);
    await send().expect(401); // what another site can send
    await send().set("x-auth-transport", "cookie").expect(200);
  });
});
```

```ts
// tests/integration/order.test.ts
import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../../src/app.js";

async function signIn() {
  const account = { email: `${randomUUID()}@example.com`, password: "correct horse battery" };
  const res = await request(app).post("/api/v1/auth/register").send(account).expect(201);
  return (res.body.data as { accessToken: string }).accessToken;
}

describe("orders", () => {
  const bearer = { type: "bearer" } as const;
  const list = (token: string, query = "") => request(app).get(`/api/v1/orders${query}`).auth(token, bearer);

  it("pages through only the caller's orders, newest first", async () => {
    const [owner, other] = [await signIn(), await signIn()];
    for (const title of ["Desk", "Chair"]) {
      await request(app).post("/api/v1/orders").auth(owner, bearer).send({ title }).expect(201);
    }

    const first = await list(owner, "?limit=1").expect(200);
    const second = await list(owner, "?limit=1&page=2").expect(200);

    expect(first.body).toMatchObject({ data: [{ title: "Chair" }], meta: { page: 1, limit: 1, total: 2 } });
    expect(second.body).toMatchObject({ data: [{ title: "Desk" }], meta: { page: 2, limit: 1, total: 2 } });
    expect((await list(other).expect(200)).body).toMatchObject({ data: [], meta: { total: 0 } });
  });

  it("caps the page size", async () => {
    await list(await signIn(), "?limit=101").expect(422);
  });
});
```
