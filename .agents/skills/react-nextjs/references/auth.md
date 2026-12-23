# Signing in

For a Next.js app in front of a separate API with sign-in, such as the auth references of the backend skills. If the Next.js app owns the database instead, use a maintained auth library rather than writing your own.

The browser never sees a token. The Next.js server signs in, keeps both tokens in `HttpOnly` cookies, and calls the API with them.

| Part | Job |
|---|---|
| `proxy.ts` | renews an expiring access token, and sends visitors without a session to the sign-in page |
| `lib/auth.ts` | `requireUser()`: verifies the token next to the data, where authorization counts |
| `features/auth/` | sign-in and sign-out actions and their forms |

```bash
npm install jose axios
```

`.env.local`, server only, never `NEXT_PUBLIC_`:

```
API_URL=http://localhost:3000/api/v1
JWT_SECRET=the-same-secret-as-the-api
```

The examples read `accessToken` and `refreshToken`. A FastAPI backend calls them `access_token` and `refresh_token`, in both directions.

## Cookies and renewal

```ts
// src/lib/session-cookies.ts
export const ACCESS_COOKIE = "access_token";
export const REFRESH_COOKIE = "refresh_token";

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export const sessionCookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 30 * 24 * 60 * 60, // as long as the API's refresh token
};
```

```ts
// src/lib/refresh.ts
import axios from "axios";
import { http } from "./http";
import type { Tokens } from "./session-cookies";

const pending = new Map<string, Promise<Tokens | null>>();

async function request(refreshToken: string, clientIp: string | null) {
  try {
    const headers = clientIp ? { "x-forwarded-for": clientIp } : {};
    const { data } = await http.post<{ data: Tokens }>("/auth/refresh", { refreshToken }, { headers });
    return data.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 401) return null; // the session is over
    throw error;
  }
}

/** A refresh token works once, so requests that arrive together share one renewal. Per server instance. */
export function renewTokens(refreshToken: string, clientIp: string | null) {
  let renewal = pending.get(refreshToken);
  if (!renewal) {
    renewal = request(refreshToken, clientIp);
    pending.set(refreshToken, renewal);
    // A request sent with the old cookie may still arrive for a moment.
    void renewal.then(
      () => setTimeout(() => pending.delete(refreshToken), 10_000),
      () => pending.delete(refreshToken),
    );
  }
  return renewal;
}
```

With several server instances, two of them can renew the same token at once, which the API treats as theft and ends the session. Use sticky sessions, or share the result through a store such as Redis.

## Proxy

It replaces the `proxy.ts` of `references/i18n.md` and keeps its locale handling.

```ts
// src/proxy.ts
import { decodeJwt } from "jose";
import { type NextRequest, NextResponse } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";
import { renewTokens } from "./lib/refresh";
import { ACCESS_COOKIE, REFRESH_COOKIE, sessionCookie } from "./lib/session-cookies";

const intl = createMiddleware(routing);
/** Pages anyone may open. The service worker fetches /offline without a session. */
const OPEN = ["/login", "/offline"];

function expiresSoon(token: string | undefined) {
  if (!token) return true;
  try {
    return (decodeJwt(token).exp ?? 0) * 1000 < Date.now() + 30_000;
  } catch {
    return true;
  }
}

/** New tokens when the access token is running out, null when the session is over. */
async function renew(request: NextRequest) {
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken || !expiresSoon(request.cookies.get(ACCESS_COOKIE)?.value)) return undefined;

  // An unreachable API does not end a session: the next request tries again.
  const clientIp = request.headers.get("x-forwarded-for");
  const tokens = await renewTokens(refreshToken, clientIp).catch(() => undefined);
  // Changing the request's cookies lets this render, or action, see the new tokens.
  if (tokens) {
    request.cookies.set(ACCESS_COOKIE, tokens.accessToken);
    request.cookies.set(REFRESH_COOKIE, tokens.refreshToken);
  } else if (tokens === null) {
    request.cookies.delete(ACCESS_COOKIE);
    request.cookies.delete(REFRESH_COOKIE);
  }
  return tokens;
}

export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const locale = routing.locales.find((code) => pathname === `/${code}` || pathname.startsWith(`/${code}/`));
  if (!locale) return intl(request); // adds the locale, then comes back here

  const tokens = await renew(request);

  // Actions check for themselves with requireUser(), so only page loads are redirected.
  const allowed =
    request.method !== "GET" || OPEN.includes(pathname.slice(locale.length + 1)) || request.cookies.has(ACCESS_COOKIE);
  const login = new URL(`/${locale}/login?${new URLSearchParams({ from: pathname + search }).toString()}`, request.url);
  const response = allowed ? intl(request) : NextResponse.redirect(login);

  if (tokens) {
    response.cookies.set(ACCESS_COOKIE, tokens.accessToken, sessionCookie);
    response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, sessionCookie);
  } else if (tokens === null) {
    response.cookies.delete(ACCESS_COOKIE);
    response.cookies.delete(REFRESH_COOKIE);
  }
  return response;
}

export const config = {
  matcher: "/((?!api|trpc|_next|_vercel|.*\\..*).*)",
};
```

## Checking the user

```ts
// src/lib/auth.ts
import "server-only";
import { jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE } from "./session-cookies";

/** The signed-in user, or a redirect to sign in. `token` is for calls to the API. */
export async function requireUser() {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not set");
  const secret = new TextEncoder().encode(process.env.JWT_SECRET);

  const verified = token ? await jwtVerify(token, secret, { algorithms: ["HS256"] }).catch(() => null) : null;
  // Without the locale, which actions cannot read. The proxy adds it.
  if (!token || !verified?.payload.sub) redirect("/login");
  return { id: verified.payload.sub, token };
}
```

Call it next to the data in every page, action and route handler that needs a user. The proxy only spares people a page they cannot use.

```ts
const { token } = await requireUser();
const orders = await http.get("/orders", { headers: { Authorization: `Bearer ${token}` } });
```

Never put such a call under `"use cache"` unless the user id is part of the key.

## Sign in and out

```ts
// src/features/auth/actions.ts
"use server";

import axios from "axios";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { routing } from "@/i18n/routing";
import { http } from "@/lib/http";
import { ACCESS_COOKIE, REFRESH_COOKIE, sessionCookie, type Tokens } from "@/lib/session-cookies";

const localeSchema = z.enum(routing.locales);
const signInSchema = z.object({
  email: z.string().trim().min(1),
  password: z.string().min(1),
  from: z.string(),
  locale: localeSchema,
});

export interface SignInState {
  error?: "field_required" | "wrong_credentials" | "something_went_wrong";
  email?: string;
}

export async function signIn(_previous: SignInState, formData: FormData): Promise<SignInState> {
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "field_required" };
  const { email, password, from, locale } = parsed.data;

  try {
    // The API limits sign-in attempts by address, so pass on the visitor's.
    const clientIp = (await headers()).get("x-forwarded-for");
    const config = { headers: clientIp ? { "x-forwarded-for": clientIp } : {} };
    const { data } = await http.post<{ data: Tokens }>("/auth/login", { email, password }, config);
    const jar = await cookies();
    jar.set(ACCESS_COOKIE, data.data.accessToken, sessionCookie);
    jar.set(REFRESH_COOKIE, data.data.refreshToken, sessionCookie);
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    if (status === 401) return { error: "wrong_credentials", email };
    // The status only: the whole error holds the password.
    console.error("Sign-in failed", status ?? (error as Error).message);
    return { error: "something_went_wrong", email };
  }
  // Only a path of this app: `//host` and `/\host` lead elsewhere.
  redirect(/^\/(?![/\\])/.test(from) ? from : `/${locale}`);
}

export async function signOut(formData: FormData) {
  const locale = localeSchema.catch(routing.defaultLocale).parse(formData.get("locale"));
  const jar = await cookies();
  const refreshToken = jar.get(REFRESH_COOKIE)?.value;
  // This browser is signed out even if the API cannot be reached.
  if (refreshToken) await http.post("/auth/logout", { refreshToken }).catch(() => undefined);
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
  redirect(`/${locale}/login`);
}
```

```tsx
// src/features/auth/components/LoginForm.tsx
"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { signIn } from "../actions";

export function LoginForm({ from }: { from: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const [state, action, pending] = useActionState(signIn, {});

  return (
    <form action={action}>
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="locale" value={locale} />
      <label htmlFor="email">{t("email")}</label>
      <input id="email" name="email" type="email" autoComplete="username" defaultValue={state.email} required />
      <label htmlFor="password">{t("password")}</label>
      <input id="password" name="password" type="password" autoComplete="current-password" required />
      {state.error && <p role="alert">{t(state.error)}</p>}
      <button type="submit" disabled={pending}>
        {t("sign_in")}
      </button>
    </form>
  );
}
```

```tsx
// src/features/auth/components/SignOutButton.tsx
import { useLocale, useTranslations } from "next-intl";
import { signOut } from "../actions";

export function SignOutButton() {
  const t = useTranslations();
  const locale = useLocale();

  return (
    <form action={signOut}>
      <input type="hidden" name="locale" value={locale} />
      <button type="submit">{t("sign_out")}</button>
    </form>
  );
}
```

```tsx
// src/app/[locale]/login/page.tsx
import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { LoginForm } from "@/features/auth/components/LoginForm";

export default function LoginPage({ searchParams }: PageProps<"/[locale]/login">) {
  const t = useTranslations();
  return (
    <main>
      <h1>{t("sign_in")}</h1>
      <Suspense fallback={<p>{t("loading")}</p>}>
        <SignIn searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function SignIn({ searchParams }: Pick<PageProps<"/[locale]/login">, "searchParams">) {
  const { from } = await searchParams;
  return <LoginForm from={typeof from === "string" ? from : ""} />;
}
```

## Behind a proxy

The visitor's address comes from `x-forwarded-for`. Run Next.js behind a proxy that sets it, and tell the API to trust the hop in front of it (`trust proxy` in Express). Without such a proxy the visitor chooses the value, and the API's sign-in limit can be dodged.

## Tests

```ts
// src/lib/refresh.test.ts
import { AxiosError, type AxiosResponse } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { http } from "./http";
import { renewTokens } from "./refresh";

const post = vi.spyOn(http, "post");

describe("renewTokens", () => {
  // Braces matter: a function returned from beforeEach runs again as cleanup.
  beforeEach(() => {
    post.mockReset();
  });

  it("renews once for requests that arrive together", async () => {
    const tokens = { accessToken: "a2", refreshToken: "r2" };
    post.mockResolvedValue({ data: { data: tokens } });

    await expect(Promise.all([renewTokens("r1", null), renewTokens("r1", null)])).resolves.toEqual([tokens, tokens]);
    expect(post).toHaveBeenCalledOnce();
  });

  it("reports a session that is over", async () => {
    const response = { status: 401 } as AxiosResponse;
    post.mockRejectedValue(new AxiosError("Unauthorized", undefined, undefined, undefined, response));

    await expect(renewTokens("revoked", null)).resolves.toBeNull();
  });
});
```

```tsx
// src/features/auth/components/LoginForm.test.tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/i18n/locales/en.json";
import { violations } from "@/test/axe";
import { LoginForm } from "./LoginForm";

vi.mock("../actions", () => ({ signIn: vi.fn().mockResolvedValue({ error: "wrong_credentials" }) }));

describe("LoginForm", () => {
  it("shows the translated reason when sign-in fails", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <LoginForm from="" />
      </NextIntlClientProvider>,
    );

    // Fill the fields: an empty required field stops the form before the action.
    fireEvent.change(screen.getByLabelText(messages.email), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText(messages.password), { target: { value: "wrong horse battery" } });
    fireEvent.click(screen.getByRole("button", { name: messages.sign_in }));

    expect(await screen.findByText(messages.wrong_credentials)).toBeTruthy();
    expect(await violations()).toEqual([]);
  });
});
```
