# Data, caching, mutations, security

## Server and client components

- Fetch in Server Components, directly from the data layer. Do not call your own route handlers from the server.
- Pass only serializable props to client components, and only the fields they need: props are sent to the browser.
- To nest server content inside a client wrapper, pass it as `children`.
- Guard server-only modules with `import "server-only"`.

## Calling APIs

Use axios for calls to other services, from one client per API. Next's `fetch` cache options do not apply to it: cache the calling function with `use cache` instead.

```bash
npm install axios
```

```ts
// src/lib/http.ts
import axios from "axios";

/** For Server Components and actions. The base URL is a server-only variable. */
export const http = axios.create({ baseURL: process.env.API_URL, timeout: 10_000 });
```

## Data access

```ts
// src/features/orders/data.ts
import "server-only";
import { cacheLife, cacheTag } from "next/cache";

export interface Order {
  id: string;
  title: string;
}

const orders = new Map<string, Order>([["1", { id: "1", title: "Desk" }]]);

export async function getOrder(id: string): Promise<Order | undefined> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`order-${id}`);
  return orders.get(id); // replace with a database query
}

export async function saveOrderTitle(id: string, title: string): Promise<void> {
  orders.set(id, { id, title });
}
```

- Start independent requests together; avoid waterfalls.

## Caching (Cache Components)

Enabled with `cacheComponents: true` in `next.config.ts`. Without it the older model applies (see `caching-without-cache-components.md` in the bundled guides).

| Need | Use |
|---|---|
| cache a function or component | `"use cache"` + `cacheLife()` |
| name it for invalidation | `cacheTag()` |
| the writer must see the change at once (server action) | `updateTag(tag)` |
| stale-while-revalidate (also route handlers) | `revalidateTag(tag, "max")` |
| fresh on every request | no directive; wrap in `<Suspense>` |

Never cache per-user data under a key that does not include the user. Read cookies outside the cached function and pass values in as arguments.

## Mutations

```ts
// src/app/[locale]/orders/actions.ts
"use server";

import { updateTag } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { saveOrderTitle } from "@/features/orders/data";

const schema = z.object({ id: z.string().min(1), title: z.string().trim().min(1).max(200) });

// Actions return translation keys, not sentences.
export async function renameOrder(_previous: { error?: "title_required" }, formData: FormData) {
  await requireUser();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "title_required" as const };

  // Also check that this user may edit this order.
  await saveOrderTitle(parsed.data.id, parsed.data.title);
  updateTag(`order-${parsed.data.id}`);
  return {};
}
```

`requireUser` is your auth helper. Return expected errors as keys; throw unexpected ones.

```tsx
// src/app/[locale]/orders/_components/RenameForm.tsx
"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { renameOrder } from "../actions";

export function RenameForm({ id }: { id: string }) {
  const t = useTranslations();
  const [state, action, pending] = useActionState(renameOrder, {});

  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <label htmlFor="title">{t("title")}</label>
      <input id="title" name="title" />
      {state.error && <p role="alert">{t(state.error)}</p>}
      <button type="submit" disabled={pending}>
        {t("save")}
      </button>
    </form>
  );
}
```

## Route handlers

Use for webhooks, public APIs and non-UI clients. Verify webhook signatures on the raw body.

Answer in the `api-design` shapes with camelCase keys: `Response.json({ success: true, data, meta })`, or `{ success: false, error: { code, message, details, requestId } }` with the error status.

## Proxy

For redirects, rewrites and optimistic checks, with a `matcher`. It is not the only line of defence: check authorization again next to the data.

## Security

- Authorize in the data layer, not only in layouts (layouts do not re-run on every navigation).
- Send security headers from the start (below).
- Keep Next.js patched.
- Do not log or serialize whole user records.

```ts
// src/lib/security-headers.ts
const dev = process.env.NODE_ENV === "development";

// Prerendered pages cannot carry a nonce, so inline scripts are allowed.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];
```

```ts
// add to next.config.ts
import { securityHeaders } from "./src/lib/security-headers";

// in nextConfig:
headers: async () => [{ source: "/:path*", headers: securityHeaders }],
```

Name each other origin the browser calls or loads from in the policy (`connect-src`, `img-src`). The policy stops scripts from other origins, framing and form posts elsewhere, but not an injected inline script. Where that is required, use a nonce set in the proxy, which renders every page per request and gives up Cache Components' static shell (see the bundled `content-security-policy.md`).

## Performance

`next/image` with sizes, `next/font`, `next/link`, `next/dynamic` for heavy client widgets, streaming with Suspense.

## Deployment

`next build && next start`, or `output: "standalone"` for containers. With several instances, configure a shared cache handler. `NEXT_PUBLIC_*` values are fixed at build time.

## Hydration errors

Caused by server and client rendering differently: dates, random values, `window` checks during render, or invalid HTML nesting. Fix the source; do not suppress.
