# Data, caching, mutations, security

## Server and client components

- Fetch in Server Components, directly from the data layer. Do not call your own route handlers from the server.
- Pass only serializable props to client components, and only the fields they need: props are sent to the browser.
- To nest server content inside a client wrapper, pass it as `children`.
- Guard server-only modules with `import "server-only"`.

## Data access

```ts
// src/lib/orders.ts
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
// src/app/orders/actions.ts
"use server";

import { updateTag } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { saveOrderTitle } from "@/lib/orders";

const schema = z.object({ id: z.string().min(1), title: z.string().trim().min(1).max(200) });

export async function renameOrder(_previous: { error?: string }, formData: FormData) {
  await requireUser();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Enter a title" };

  // Also check that this user may edit this order.
  await saveOrderTitle(parsed.data.id, parsed.data.title);
  updateTag(`order-${parsed.data.id}`);
  return {};
}
```

`requireUser` is your auth helper. Use `useActionState` in the client for pending and error states. Return expected errors; throw unexpected ones.

## Route handlers

Use for webhooks, public APIs and non-UI clients. Verify webhook signatures on the raw body.

## Proxy

For redirects, rewrites and optimistic checks, with a `matcher`. It is not the only line of defence: check authorization again next to the data.

## Security

- Authorize in the data layer, not only in layouts (layouts do not re-run on every navigation).
- Set security headers in `next.config.ts` or the proxy; consider a CSP.
- Keep Next.js patched.
- Do not log or serialize whole user records.

## Performance

`next/image` with sizes, `next/font`, `next/link`, `next/dynamic` for heavy client widgets, streaming with Suspense.

## Deployment

`next build && next start`, or `output: "standalone"` for containers. With several instances, configure a shared cache handler. `NEXT_PUBLIC_*` values are fixed at build time.

## Hydration errors

Caused by server and client rendering differently: dates, random values, `window` checks during render, or invalid HTML nesting. Fix the source; do not suppress.
