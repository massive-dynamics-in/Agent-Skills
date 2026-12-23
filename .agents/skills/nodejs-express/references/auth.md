# Signup, login and refresh tokens

Use a maintained auth provider instead when the project allows it. If it does not, this is the minimum.

- Passwords hashed with Argon2id, at least 15 characters (password-only login).
- Access token: JWT, 15 minutes. Verified by `authenticate` (`references/best-practices.md`).
- Refresh token: random, single use, only its hash is stored. Reusing one revokes every token from that login.
- Tokens are returned in the body for API and mobile clients. For a browser app, send the refresh token as an `HttpOnly`, `Secure`, `SameSite` cookie and add CSRF protection.

```bash
npm install @node-rs/argon2 jose express-rate-limit
```

```ts
// src/schemas/auth.ts
import { z } from "zod";

const email = z.string().trim().toLowerCase().pipe(z.email());

export const registerSchema = z.strictObject({ email, password: z.string().min(15).max(128) });
export const loginSchema = z.strictObject({ email, password: z.string().min(1).max(128) });
export const refreshSchema = z.strictObject({ refreshToken: z.string().min(1).max(200) });

export type Credentials = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
```

```ts
// src/services/auth.ts
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { SignJWT } from "jose";
import type { Credentials } from "../schemas/auth.js";
import { AppError, conflict } from "../utils/errors.js";

const ACCESS_TTL = "15m";
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthUser {
  id: string;
  email: string;
  passwordHash: string;
}

export interface RefreshRecord {
  userId: string;
  familyId: string;
  expiresAt: number;
  used: boolean;
}

export interface AuthStore {
  /** Returns undefined when the email is taken. Back it with a unique index. */
  createUser(email: string, passwordHash: string): Promise<AuthUser | undefined>;
  findUserByEmail(email: string): Promise<AuthUser | undefined>;
  saveRefresh(tokenHash: string, record: RefreshRecord): Promise<void>;
  /** Marks the token used and returns it as it was before, in one atomic step. */
  useRefresh(tokenHash: string): Promise<RefreshRecord | undefined>;
  revokeFamily(familyId: string): Promise<void>;
}

// Replace with your database. In memory, everything is lost on restart.
export function createMemoryAuthStore(): AuthStore {
  const users = new Map<string, AuthUser>();
  const tokens = new Map<string, RefreshRecord>();

  return {
    async createUser(email, passwordHash) {
      if (users.has(email)) return undefined;
      const user = { id: randomUUID(), email, passwordHash };
      users.set(email, user);
      return user;
    },
    async findUserByEmail(email) {
      return users.get(email);
    },
    async saveRefresh(tokenHash, record) {
      tokens.set(tokenHash, record);
    },
    async useRefresh(tokenHash) {
      const record = tokens.get(tokenHash);
      if (record) tokens.set(tokenHash, { ...record, used: true });
      return record;
    },
    async revokeFamily(familyId) {
      for (const [key, record] of tokens) if (record.familyId === familyId) tokens.delete(key);
    },
  };
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const wrongCredentials = () => new AppError(401, "INVALID_CREDENTIALS", "Wrong email or password");
const invalidRefresh = () => new AppError(401, "REFRESH_INVALID", "Sign in again");

export function createAuthService(store: AuthStore, secret: Uint8Array) {
  // Verified when the email is unknown, so both failures take similar time.
  const dummyHash = hash(randomUUID());

  async function issueTokens(userId: string, familyId: string = randomUUID()) {
    const refreshToken = randomBytes(32).toString("base64url");
    const expiresAt = Date.now() + REFRESH_TTL_MS;
    await store.saveRefresh(sha256(refreshToken), { userId, familyId, expiresAt, used: false });
    const accessToken = await new SignJWT()
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime(ACCESS_TTL)
      .sign(secret);
    return { accessToken, refreshToken };
  }

  return {
    async register({ email, password }: Credentials) {
      const user = await store.createUser(email, await hash(password));
      if (!user) throw conflict("Email already registered");
      return issueTokens(user.id);
    },
    async login({ email, password }: Credentials) {
      const user = await store.findUserByEmail(email);
      const matches = await verify(user?.passwordHash ?? (await dummyHash), password);
      if (!user || !matches) throw wrongCredentials();
      return issueTokens(user.id);
    },
    async refresh(token: string) {
      const record = await store.useRefresh(sha256(token));
      if (!record) throw invalidRefresh();
      if (record.used) {
        // A used token came back, so someone else may hold a copy.
        await store.revokeFamily(record.familyId);
        throw invalidRefresh();
      }
      if (record.expiresAt < Date.now()) throw invalidRefresh();
      return issueTokens(record.userId, record.familyId);
    },
    async logout(token: string) {
      const record = await store.useRefresh(sha256(token));
      if (record) await store.revokeFamily(record.familyId);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
```

```ts
// src/controllers/auth.ts
import type { Request, Response } from "express";
import type { Credentials, RefreshInput } from "../schemas/auth.js";
import type { AuthService } from "../services/auth.js";
import { sendSuccess } from "../utils/response.js";

export function createAuthController(auth: AuthService) {
  return {
    register: async (_req: Request, res: Response) => {
      sendSuccess(res, await auth.register(res.locals.body as Credentials), 201);
    },
    login: async (_req: Request, res: Response) => {
      sendSuccess(res, await auth.login(res.locals.body as Credentials));
    },
    refresh: async (_req: Request, res: Response) => {
      const { refreshToken } = res.locals.body as RefreshInput;
      sendSuccess(res, await auth.refresh(refreshToken));
    },
    logout: async (_req: Request, res: Response) => {
      const { refreshToken } = res.locals.body as RefreshInput;
      await auth.logout(refreshToken);
      res.status(204).end();
    },
  };
}
```

```ts
// src/routes/auth.ts
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { createAuthController } from "../controllers/auth.js";
import { validate } from "../middlewares/validate.js";
import { loginSchema, refreshSchema, registerSchema } from "../schemas/auth.js";
import type { AuthService } from "../services/auth.js";
import { AppError } from "../utils/errors.js";

export function createAuthRouter(auth: AuthService) {
  const router = Router();
  const controller = createAuthController(auth);
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, "RATE_LIMITED", "Too many requests")),
  });

  router.post("/register", limiter, validate("body", registerSchema), controller.register);
  router.post("/login", limiter, validate("body", loginSchema), controller.login);
  router.post("/refresh", validate("body", refreshSchema), controller.refresh);
  router.post("/logout", validate("body", refreshSchema), controller.logout);
  return router;
}
```

## Wiring

Add `JWT_SECRET: z.string().min(32),` to the schema in `config/env.ts`, a placeholder to `.env.example`, and a test value to `env` in `vitest.config.ts`. Then in `routes/index.ts`:

```ts
const secret = new TextEncoder().encode(env.JWT_SECRET);
apiRouter.use("/auth", createAuthRouter(createAuthService(createMemoryAuthStore(), secret)));
```

Protect a route with `authenticate(secret)`, and check ownership of the record in the service.

## Tests

```ts
// tests/integration/auth.test.ts
import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { authenticate } from "../../src/middlewares/authenticate.js";
import { errorHandler } from "../../src/middlewares/error-handler.js";
import { createAuthRouter } from "../../src/routes/auth.js";
import { createAuthService, createMemoryAuthStore } from "../../src/services/auth.js";
import { sendSuccess } from "../../src/utils/response.js";

const secret = new TextEncoder().encode("test-secret-that-is-at-least-32-bytes");
const account = { email: "ada@example.com", password: "correct horse battery" };

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/auth", createAuthRouter(createAuthService(createMemoryAuthStore(), secret)));
  app.get("/me", authenticate(secret), (_req, res) => {
    sendSuccess(res, { id: res.locals.userId as string });
  });
  app.use(errorHandler);
  return app;
}

describe("auth", () => {
  let app: ReturnType<typeof buildApp>;
  let tokens: { accessToken: string; refreshToken: string };

  beforeEach(async () => {
    app = buildApp();
    const res = await request(app).post("/auth/register").send(account).expect(201);
    tokens = res.body.data as typeof tokens;
  });

  const refresh = (refreshToken: string) => request(app).post("/auth/refresh").send({ refreshToken });

  it("accepts the access token on a protected route", async () => {
    await request(app).get("/me").auth(tokens.accessToken, { type: "bearer" }).expect(200);
    await request(app).get("/me").expect(401);
  });

  it("rejects a short password and a taken email", async () => {
    await request(app).post("/auth/register").send({ email: "b@example.com", password: "short" }).expect(422);
    await request(app).post("/auth/register").send(account).expect(409);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrong = await request(app).post("/auth/login").send({ ...account, password: "nope" }).expect(401);
    const unknown = await request(app).post("/auth/login").send({ ...account, email: "x@example.com" }).expect(401);

    // Everything but the request id matches.
    const { code, message } = wrong.body.error as { code: string; message: string };
    expect(unknown.body.error).toMatchObject({ code, message });
  });

  it("revokes the whole login when a refresh token is reused", async () => {
    const next = await refresh(tokens.refreshToken).expect(200);

    await refresh(tokens.refreshToken).expect(401);
    await refresh((next.body.data as typeof tokens).refreshToken).expect(401);
  });

  it("cannot refresh after logout", async () => {
    await request(app).post("/auth/logout").send({ refreshToken: tokens.refreshToken }).expect(204);
    await refresh(tokens.refreshToken).expect(401);
  });
});
```
