# Signup, login and refresh tokens

Use a maintained auth provider instead when the project allows it. If it does not, this is the minimum. The guard is in `references/project-structure.md`.

- Passwords hashed with Argon2id, at least 15 characters (password-only login).
- Access token: JWT, 15 minutes.
- Refresh token: random, single use, only its hash is stored. Reusing one revokes every token from that login.
- Mobile apps and servers get both tokens in the body, and send the refresh token back in the body.
- A browser app sends `x-auth-transport: cookie`. The refresh token then travels only in an `HttpOnly`, `SameSite=Strict` cookie, and the access token stays in the app's memory. Never put either in `localStorage`.
- `register` and `login` allow 10 attempts in 15 minutes per address. The count is kept per process; use a shared store with more than one instance.

```bash
npm install @node-rs/argon2 @nestjs/throttler
```

The cookie is `SameSite=Strict`, so the web app and the API must be on the same site: one origin behind a proxy (the Vite dev proxy does this), or subdomains of one domain.

```ts
// src/auth/dto/auth.dto.ts
import { z } from "zod";

const email = z.string().trim().toLowerCase().pipe(z.email());

export const registerSchema = z.strictObject({ email, password: z.string().min(15).max(128) });
export const loginSchema = z.strictObject({ email, password: z.string().min(1).max(128) });
// The body is empty when the token travels in the cookie.
export const refreshSchema = z.strictObject({ refreshToken: z.string().min(1).max(200).optional() }).default({});

// refreshToken is absent when it travels in the cookie. For the API documentation.
export const tokensSchema = z.object({ accessToken: z.string(), refreshToken: z.string().optional() });

export type CredentialsDto = z.infer<typeof loginSchema>;
export type RefreshDto = z.infer<typeof refreshSchema>;
```

```ts
// src/auth/auth.service.ts
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { ConflictException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { SignJWT } from "jose";
import { JWT_SECRET } from "../common/jwt-auth.guard.js";
import type { CredentialsDto } from "./dto/auth.dto.js";

const ACCESS_TTL = "15m";
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

interface RefreshRecord {
  userId: string;
  familyId: string;
  expiresAt: number;
  used: boolean;
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const invalidRefresh = () => new UnauthorizedException({ code: "REFRESH_INVALID", message: "Sign in again" });

@Injectable()
export class AuthService {
  // Replace both with your database, the email unique. In memory, everything is lost on restart.
  private readonly users = new Map<string, { id: string; passwordHash: string }>();
  private readonly tokens = new Map<string, RefreshRecord>();
  // Verified when the email is unknown, so both failures take similar time.
  private readonly dummyHash = hash(randomUUID());

  constructor(@Inject(JWT_SECRET) private readonly secret: Uint8Array) {}

  async register({ email, password }: CredentialsDto): Promise<TokenPair> {
    const passwordHash = await hash(password);
    if (this.users.has(email)) throw new ConflictException("Email already registered");
    const id = randomUUID();
    this.users.set(email, { id, passwordHash });
    return this.issue(id, randomUUID());
  }

  async login({ email, password }: CredentialsDto): Promise<TokenPair> {
    const user = this.users.get(email);
    const matches = await verify(user?.passwordHash ?? (await this.dummyHash), password);
    if (!user || !matches) {
      throw new UnauthorizedException({ code: "INVALID_CREDENTIALS", message: "Wrong email or password" });
    }
    return this.issue(user.id, randomUUID());
  }

  async refresh(token: string): Promise<TokenPair> {
    const record = this.use(token);
    if (!record) throw invalidRefresh();
    if (record.used) {
      // A used token came back, so someone else may hold a copy.
      this.revoke(record.familyId);
      throw invalidRefresh();
    }
    if (record.expiresAt < Date.now()) throw invalidRefresh();
    return this.issue(record.userId, record.familyId);
  }

  logout(token: string): void {
    const record = this.use(token);
    if (record) this.revoke(record.familyId);
  }

  /** Marks the token used and returns it as it was before. One atomic step in a database. */
  private use(token: string): RefreshRecord | undefined {
    const key = digest(token);
    const record = this.tokens.get(key);
    if (record) this.tokens.set(key, { ...record, used: true });
    return record;
  }

  private revoke(familyId: string): void {
    for (const [key, record] of this.tokens) if (record.familyId === familyId) this.tokens.delete(key);
  }

  private async issue(userId: string, familyId: string): Promise<TokenPair> {
    const refreshToken = randomBytes(32).toString("base64url");
    const expiresAt = Date.now() + REFRESH_TTL_MS;
    this.tokens.set(digest(refreshToken), { userId, familyId, expiresAt, used: false });
    const accessToken = await new SignJWT()
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime(ACCESS_TTL)
      .sign(this.secret);
    return { accessToken, refreshToken };
  }
}
```

```ts
// src/auth/auth.controller.ts
import { posix } from "node:path";
import { Body, Controller, HttpCode, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { CookieOptions, Request, Response } from "express";
import { ApiSuccess } from "../common/api-docs.js";
import { Public } from "../common/public.decorator.js";
import { AuthService, REFRESH_TTL_MS, type TokenPair } from "./auth.service.js";
import { type CredentialsDto, loginSchema, type RefreshDto, refreshSchema, registerSchema, tokensSchema } from "./dto/auth.dto.js";

const COOKIE = "refresh_token";
/** A browser asks for the cookie with this header, which another site cannot send. */
const usesCookie = (request: Request) => request.header("x-auth-transport") === "cookie";

@Public()
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post("register")
  @ApiSuccess(201, tokensSchema)
  @UseGuards(ThrottlerGuard)
  async register(
    @Body({ schema: registerSchema }) dto: CredentialsDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.send(request, response, await this.auth.register(dto));
  }

  @Post("login")
  @ApiSuccess(200, tokensSchema)
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  async login(
    @Body({ schema: loginSchema }) dto: CredentialsDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.send(request, response, await this.auth.login(dto));
  }

  @Post("refresh")
  @ApiSuccess(200, tokensSchema)
  @HttpCode(200)
  async refresh(
    @Body({ schema: refreshSchema }) dto: RefreshDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.send(request, response, await this.auth.refresh(this.received(request, dto)));
  }

  @Post("logout")
  @HttpCode(204)
  logout(
    @Body({ schema: refreshSchema }) dto: RefreshDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): void {
    this.auth.logout(this.received(request, dto));
    if (usesCookie(request)) response.clearCookie(COOKIE, this.cookieOptions(request));
  }

  /** The cookie counts only with the header, so a forged request from another site carries no token. */
  private received(request: Request, dto: RefreshDto): string {
    const cookies = request.cookies as Record<string, string | undefined>;
    // An empty token matches nothing.
    return (usesCookie(request) ? cookies[COOKIE] : dto.refreshToken) ?? "";
  }

  private send(request: Request, response: Response, tokens: TokenPair) {
    response.setHeader("cache-control", "no-store");
    if (!usesCookie(request)) return tokens;
    response.cookie(COOKIE, tokens.refreshToken, { ...this.cookieOptions(request), maxAge: REFRESH_TTL_MS });
    return { accessToken: tokens.accessToken };
  }

  private cookieOptions(request: Request): CookieOptions {
    return {
      httpOnly: true,
      sameSite: "strict",
      secure: this.config.get("NODE_ENV") !== "development",
      path: posix.dirname(request.path), // the auth routes and nowhere else
    };
  }
}
```

```ts
// src/auth/auth.module.ts
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { minutes, ThrottlerModule } from "@nestjs/throttler";
import { jwtSecretProvider } from "../common/jwt-auth.guard.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        errorMessage: "Too many requests",
        throttlers: [{ ttl: minutes(15), limit: config.get("NODE_ENV") === "test" ? 1000 : 10 }],
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, jwtSecretProvider],
})
export class AuthModule {}
```

Add `AuthModule` to the `imports` of `AppModule`. Give each user's data the owner's id, as `orders` does.

## Tests

```ts
// test/auth.e2e-spec.ts
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { configureApp } from "../src/common/configure-app.js";

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

describe("auth (e2e)", () => {
  let app: INestApplication;
  let account: { email: string; password: string };
  let tokens: Tokens;

  beforeAll(async () => {
    vi.stubEnv("JWT_SECRET", "test-secret-that-is-at-least-32-bytes");
    // Imported after the stub: the settings are validated when the module loads.
    const { AppModule } = await import("../src/app.module.js");
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(() => app.close());

  const post = (path: string, body?: object) => request(app.getHttpServer()).post(`/api/v1/auth/${path}`).send(body);

  beforeEach(async () => {
    account = { email: `${randomUUID()}@example.com`, password: "correct horse battery" };
    const res = await post("register", account).expect(201);
    tokens = res.body.data as Tokens;
  });

  it("accepts the access token on a protected route", async () => {
    const orders = () => request(app.getHttpServer()).get("/api/v1/orders");

    await orders().auth(tokens.accessToken, { type: "bearer" }).expect(200);
    await orders().expect(401);
  });

  it("rejects a short password and a taken email", async () => {
    await post("register", { email: "b@example.com", password: "short" }).expect(422);
    await post("register", account).expect(409);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrong = await post("login", { ...account, password: "nope" }).expect(401);
    const unknown = await post("login", { ...account, email: "x@example.com" }).expect(401);

    // Everything but the request id matches.
    const { code, message } = wrong.body.error as { code: string; message: string };
    expect(unknown.body.error).toMatchObject({ code, message });
  });

  it("revokes the whole login when a refresh token is reused", async () => {
    const next = await post("refresh", { refreshToken: tokens.refreshToken }).expect(200);

    await post("refresh", { refreshToken: tokens.refreshToken }).expect(401);
    await post("refresh", { refreshToken: (next.body.data as Tokens).refreshToken }).expect(401);
  });

  it("cannot refresh after logout", async () => {
    await post("logout", { refreshToken: tokens.refreshToken }).expect(204);
    await post("refresh", { refreshToken: tokens.refreshToken }).expect(401);
  });

  it("keeps a browser's refresh token in a cookie that needs the header", async () => {
    const res = await post("login", account).set("x-auth-transport", "cookie").expect(200);
    const cookie = res.get("set-cookie")?.[0] ?? "";

    expect(cookie).toMatch(/^refresh_token=.+; Path=\/api\/v1\/auth; .*HttpOnly; Secure; SameSite=Strict/);
    expect(res.body.data).not.toHaveProperty("refreshToken");

    const send = () => post("refresh").set("cookie", cookie);
    await send().expect(401); // what another site can send
    await send().set("x-auth-transport", "cookie").expect(200);
  });
});
```
