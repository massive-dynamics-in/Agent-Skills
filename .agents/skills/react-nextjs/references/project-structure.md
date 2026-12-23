# Next.js project structure

```bash
npx create-next-app@latest my-app --ts --app --src-dir --tailwind --eslint
```

```
src/
├── app/
│   ├── layout.tsx            # root layout (required)
│   ├── page.tsx
│   ├── error.tsx  not-found.tsx  loading.tsx
│   ├── (marketing)/          # route group, not in the URL
│   ├── orders/
│   │   ├── page.tsx
│   │   ├── [id]/page.tsx
│   │   ├── actions.ts        # "use server"
│   │   └── _components/      # private to this route
│   └── api/webhooks/route.ts
├── components/               # shared UI
├── features/                 # domain logic and components
├── lib/                      # server and shared utilities
└── proxy.ts
```

## File conventions

| File | Purpose |
|---|---|
| `page.tsx` | makes a route public |
| `layout.tsx` | shared shell that persists across navigation |
| `loading.tsx` | Suspense fallback for the segment |
| `error.tsx` | error boundary (client component) |
| `not-found.tsx` | rendered by `notFound()` |
| `route.ts` | HTTP handler; cannot sit beside `page.tsx` |

## Pages with params

```tsx
// src/app/orders/[id]/page.tsx
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getOrder } from "@/lib/orders";

export const metadata: Metadata = { title: "Order" };

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p>Loading order...</p>}>
      <OrderDetails params={params} />
    </Suspense>
  );
}

async function OrderDetails({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await getOrder(id);
  if (!order) notFound();

  return <h1>{order.title}</h1>;
}
```

With Cache Components, awaiting request data goes inside `<Suspense>` so the rest of the page can be prerendered.
