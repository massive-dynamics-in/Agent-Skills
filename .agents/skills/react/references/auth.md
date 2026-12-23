# Signing in (client-rendered apps)

For a single-page app that calls an API with sign-in, such as the auth references of the backend skills. In Next.js, use the `react-nextjs` skill's `references/auth.md` instead: the server holds the tokens there.

- The access token stays in memory. The refresh token is an `HttpOnly` cookie that the API sets when a request says `x-auth-transport: cookie`. Neither goes into `localStorage`, where any script on the page could read it.
- A 401 renews the session once and repeats the request. Only one renewal runs at a time, across tabs, because a refresh token works only once.
- The API must be on the same site as the app: behind the same origin (the dev proxy does this) or a subdomain of it.
- Hiding a page is not access control. The API checks every request.

The examples read `accessToken`. A FastAPI backend calls it `access_token`.

## Session

Importing this file adds sign-in to the client in `lib/api.ts`.

```ts
// src/lib/session.ts
import axios from "axios";
import { ApiError, http, type Success } from "./api";

let accessToken: string | null = null;
let refreshing: Promise<boolean> | undefined;
let sessionEnded = () => {};

export const hasSession = () => accessToken !== null;
export const setAccessToken = (token: string | null) => {
  accessToken = token;
};
/** Called when a request finds the session over, for example to show the sign-in page. */
export const onSessionEnd = (handler: () => void) => {
  sessionEnded = handler;
};

// Ask for the refresh token as a cookie.
http.defaults.withCredentials = true;
http.defaults.headers.common["x-auth-transport"] = "cookie";

// Web Locks makes other tabs wait their turn.
const exclusive = (task: () => Promise<boolean>) =>
  "locks" in navigator ? navigator.locks.request("auth-refresh", task) : task();

/** A new access token from the cookie. False when there is no session to renew. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= exclusive(async () => {
    try {
      const { data } = await http.post<Success<{ accessToken: string }>>("/auth/refresh");
      accessToken = data.data.accessToken;
      return true;
    } catch (error) {
      // Offline or a server error says nothing about the session.
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      accessToken = null;
      return false;
    }
  }).finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

// Wraps the part that sends a request, so a repeat happens once and errors stay as before.
const transport = axios.getAdapter(axios.defaults.adapter);

http.defaults.adapter = async (config) => {
  const send = () => {
    if (accessToken) config.headers.set("authorization", `Bearer ${accessToken}`);
    return transport(config);
  };
  try {
    return await send();
  } catch (error) {
    const unauthorized = axios.isAxiosError(error) && error.response?.status === 401;
    // A 401 from the auth routes means wrong credentials or no session.
    if (!unauthorized || config.url?.startsWith("/auth/")) throw error;
    if (await refreshSession()) return send();
    sessionEnded();
    throw error;
  }
};
```

## Sign in and out

```ts
// src/features/auth/schema.ts
import type { TFunction } from "i18next";
import { z } from "zod";

export const createLoginSchema = (t: TFunction) =>
  z.object({
    email: z.string().trim().min(1, t("field_required")),
    password: z.string().min(1, t("field_required")),
  });

export type LoginValues = z.infer<ReturnType<typeof createLoginSchema>>;
```

```ts
// src/features/auth/api.ts
import { api, http } from "@/lib/api";
import { setAccessToken } from "@/lib/session";
import type { LoginValues } from "./schema";

export async function signIn(values: LoginValues) {
  const session = await api<{ accessToken: string }>("/auth/login", { method: "POST", data: values });
  setAccessToken(session.accessToken);
}

export async function signOut() {
  // Fails offline. The cookie is then still there, so the user is still signed in.
  await http.post("/auth/logout");
  setAccessToken(null);
}
```

```tsx
// src/features/auth/components/LoginForm.tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/lib/api";
import { signIn } from "../api";
import { createLoginSchema, type LoginValues } from "../schema";

export function LoginForm({ onSignedIn }: { onSignedIn: () => void }) {
  const { t } = useTranslation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(createLoginSchema(t)),
    defaultValues: { email: "", password: "" },
  });

  const submit = handleSubmit(async (values) => {
    try {
      await signIn(values);
      onSignedIn();
    } catch (error) {
      const wrong = error instanceof ApiError && error.status === 401;
      setError("root", { message: t(wrong ? "wrong_credentials" : "something_went_wrong") });
    }
  });

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor="email">{t("email")}</label>
      <input
        id="email"
        type="email"
        autoComplete="username"
        aria-invalid={!!errors.email}
        aria-describedby="email-error"
        {...register("email")}
      />
      <p id="email-error" role="alert">
        {errors.email?.message}
      </p>
      <label htmlFor="password">{t("password")}</label>
      <input
        id="password"
        type="password"
        autoComplete="current-password"
        aria-invalid={!!errors.password}
        aria-describedby="password-error"
        {...register("password")}
      />
      <p id="password-error" role="alert">
        {errors.password?.message}
      </p>
      <p role="alert">{errors.root?.message}</p>
      <button type="submit" disabled={isSubmitting}>
        {t("sign_in")}
      </button>
    </form>
  );
}
```

```tsx
// src/features/auth/components/SignOutButton.tsx
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { signOut } from "../api";

export function SignOutButton({ onSignedOut }: { onSignedOut: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState(false);

  const leave = async () => {
    try {
      await signOut();
    } catch {
      setFailed(true);
      return;
    }
    queryClient.clear(); // the next user must not see this one's data
    onSignedOut();
  };

  return (
    <>
      <button type="button" onClick={() => void leave()}>
        {t("sign_out")}
      </button>
      {failed && <p role="alert">{t("something_went_wrong")}</p>}
    </>
  );
}
```

The router, the sign-in page and protected routes belong to the framework skill (`react-vite` skill's `references/auth.md`).

## Tests

```ts
// src/lib/session.test.ts
import { delay, http, HttpResponse } from "msw";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "@/test/server";
import { api } from "./api";
import { hasSession, onSessionEnd, setAccessToken } from "./session";

const unauthorized = () =>
  HttpResponse.json({ success: false, error: { code: "TOKEN_INVALID" } }, { status: 401 });
const success = (data: object) => HttpResponse.json({ success: true, data, meta: {} });

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => setAccessToken("expired"));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("session", () => {
  it("renews once for requests that expired together, then repeats them", async () => {
    let renewals = 0;
    server.use(
      http.get("*/api/v1/me", ({ request }) =>
        request.headers.get("authorization") === "Bearer fresh" ? success({ id: "u1" }) : unauthorized(),
      ),
      http.post("*/api/v1/auth/refresh", async () => {
        renewals += 1;
        await delay(20);
        return success({ accessToken: "fresh" });
      }),
    );

    await expect(Promise.all([api("/me"), api("/me")])).resolves.toEqual([{ id: "u1" }, { id: "u1" }]);
    expect(renewals).toBe(1);
  });

  it("ends the session when it cannot be renewed", async () => {
    const ended = vi.fn();
    onSessionEnd(ended);
    server.use(http.get("*/api/v1/me", unauthorized), http.post("*/api/v1/auth/refresh", unauthorized));

    await expect(api("/me")).rejects.toMatchObject({ status: 401 });
    expect(ended).toHaveBeenCalledOnce();
    expect(hasSession()).toBe(false);
  });
});
```

```tsx
// src/features/auth/components/LoginForm.test.tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { violations } from "@/test/axe";
import { server } from "@/test/server";
import { LoginForm } from "./LoginForm";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());

describe("LoginForm", () => {
  it("reports wrong credentials, then signs in", async () => {
    const user = userEvent.setup();
    const onSignedIn = vi.fn();
    const body = { success: false, error: { code: "INVALID_CREDENTIALS" } };
    server.use(
      http.post("*/api/v1/auth/login", () => HttpResponse.json(body, { status: 401 }), { once: true }),
      http.post("*/api/v1/auth/login", () =>
        HttpResponse.json({ success: true, data: { accessToken: "a1" }, meta: {} }),
      ),
    );
    render(<LoginForm onSignedIn={onSignedIn} />);
    const submit = screen.getByRole("button", { name: i18n.t("sign_in") });

    await user.type(screen.getByLabelText(i18n.t("email")), "ada@example.com");
    await user.type(screen.getByLabelText(i18n.t("password")), "wrong horse battery");
    await user.click(submit);
    expect(await screen.findByText(i18n.t("wrong_credentials"))).toBeInTheDocument();
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(await violations()).toEqual([]);

    await user.click(submit);
    await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalled());
  });
});
```
