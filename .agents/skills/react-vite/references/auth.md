# Sign-in routes

The session, the sign-in form and the sign-out button are in the `react` skill's `references/auth.md`. This file protects the routes.

## Router

It replaces the `router.tsx` of `references/project-structure.md`. Pages under `/` need a session; `/login` does not.

```tsx
// src/router.tsx
import { createBrowserRouter, type LoaderFunctionArgs, redirect } from "react-router";
import { hasSession, onSessionEnd, refreshSession } from "./lib/session";
import { ErrorPage } from "./pages/ErrorPage";

/** Runs before a protected page. After a reload, the cookie restores the session. */
async function requireSession({ request }: LoaderFunctionArgs) {
  if (hasSession() || (await refreshSession())) return null;
  const { pathname, search } = new URL(request.url);
  throw redirect(`/login?${new URLSearchParams({ from: pathname + search }).toString()}`);
}

export const router = createBrowserRouter([
  {
    path: "/login",
    ErrorBoundary: ErrorPage,
    lazy: async () => ({ Component: (await import("./pages/LoginPage")).LoginPage }),
  },
  {
    path: "/",
    loader: requireSession,
    HydrateFallback: () => null, // nothing is shown until the first check finishes
    ErrorBoundary: ErrorPage,
    lazy: async () => ({ Component: (await import("./layouts/AppLayout")).AppLayout }),
    children: [
      { index: true, lazy: async () => ({ Component: (await import("./pages/HomePage")).HomePage }) },
      { path: "*", lazy: async () => ({ Component: (await import("./pages/NotFoundPage")).NotFoundPage }) },
    ],
  },
]);

onSessionEnd(() => void router.navigate("/login"));
```

## Sign-in page

```tsx
// src/pages/LoginPage.tsx
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { LoginForm } from "@/features/auth/components/LoginForm";

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();

  const signedIn = () => {
    queryClient.clear(); // nothing cached from another account
    const from = params.get("from") ?? "/";
    // Only a path of this app: `//host` and `/\host` lead elsewhere.
    void navigate(/^\/(?![/\\])/.test(from) ? from : "/", { replace: true });
  };

  return (
    <main>
      <h1>{t("sign_in")}</h1>
      <LoginForm onSignedIn={signedIn} />
    </main>
  );
}
```

Put the sign-out button in the app layout:

```tsx
<SignOutButton onSignedOut={() => void navigate("/login")} />
```
