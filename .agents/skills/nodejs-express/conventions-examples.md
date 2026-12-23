# Code in the conventions layout

Companion to `conventions.md`. A user resource and authentication, end to end.

Take these from `references/` and the `nodejs` skill unchanged: `app.ts`, `server.ts`, `middlewares/validate.ts`, `middlewares/authenticate.ts`, `utils/errors.ts`, `utils/logger.ts`, `utils/shutdown.ts`, and the auth schemas in `schemas/auth.ts`.

```bash
npm install @node-rs/argon2 jose express-rate-limit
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
// src/utils/response.ts
import type { Response } from "express";

export function sendSuccess(res: Response, data: unknown, status = 200, meta: object = {}) {
  res.status(status).json({ success: true, data, meta });
}
```

```ts
// src/utils/tokens.ts
import { createHash, randomBytes } from "node:crypto";
import { SignJWT } from "jose";
import { env } from "../config/env.js";

export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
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

```ts
// src/middlewares/error-handler.ts
import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, notFound } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export const unknownRoute: RequestHandler = () => {
  throw notFound("Route not found");
};

function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  // body-parser errors (bad JSON, payload too large) carry a 4xx status
  const status = (err as { status?: number }).status;
  if (status && status >= 400 && status < 500) {
    return new AppError(status, "BAD_REQUEST", "Invalid request");
  }
  return new AppError(500, "INTERNAL_ERROR", "Something went wrong");
}

export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  if (res.headersSent) return next(err);

  const requestId = req.header("x-request-id") ?? randomUUID();
  const { status, code, message, details = [] } = toAppError(err);
  if (status >= 500) logger.error({ err, requestId }, "unhandled error");
  res.status(status).json({ success: false, error: { code, message, details, requestId } });
};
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

## Schemas

`schemas/auth.ts` comes from `references/auth.md`.

```ts
// src/schemas/user.ts
import { z } from "zod";

export const createUserSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().pipe(z.email()),
});
export const userParamsSchema = z.object({ id: z.uuid() });

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UserParams = z.infer<typeof userParamsSchema>;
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
// src/methods/auth.ts
import { randomUUID } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { refreshTokenModel } from "../models/refresh-token.js";
import { userModel } from "../models/user.js";
import type { Credentials } from "../schemas/auth.js";
import { AppError, conflict } from "../utils/errors.js";
import { hashToken, newRefreshToken, REFRESH_TTL_MS, signAccessToken } from "../utils/tokens.js";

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
// src/controllers/auth.ts
import type { Request, Response } from "express";
import * as authMethods from "../methods/auth.js";
import type { Credentials, RefreshInput } from "../schemas/auth.js";
import { sendSuccess } from "../utils/response.js";

export async function register(_req: Request, res: Response) {
  sendSuccess(res, await authMethods.register(res.locals.body as Credentials), 201);
}

export async function login(_req: Request, res: Response) {
  sendSuccess(res, await authMethods.login(res.locals.body as Credentials));
}

export async function refresh(_req: Request, res: Response) {
  const { refreshToken } = res.locals.body as RefreshInput;
  sendSuccess(res, await authMethods.refresh(refreshToken));
}

export async function logout(_req: Request, res: Response) {
  const { refreshToken } = res.locals.body as RefreshInput;
  await authMethods.logout(refreshToken);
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
// src/routes/auth.ts
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import * as authController from "../controllers/auth.js";
import { validate } from "../middlewares/validate.js";
import { loginSchema, refreshSchema, registerSchema } from "../schemas/auth.js";

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === "test" ? 1000 : 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

export const authRouter = Router();

authRouter.post("/register", limiter, validate("body", registerSchema), authController.register);
authRouter.post("/login", limiter, validate("body", loginSchema), authController.login);
authRouter.post("/refresh", validate("body", refreshSchema), authController.refresh);
authRouter.post("/logout", validate("body", refreshSchema), authController.logout);
```

```ts
// src/routes/index.ts
import { Router } from "express";
import { authRouter } from "./auth.js";
import { userRouter } from "./user.js";

export const apiRouter = Router();
apiRouter.use("/auth", authRouter);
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
});
```
