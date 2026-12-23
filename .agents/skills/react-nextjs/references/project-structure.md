# Next.js project structure

```bash
npx create-next-app@latest my-app --ts --app --src-dir --tailwind --eslint
cd my-app
npm install zod
npm pkg set scripts.typecheck="next typegen && tsc --noEmit"
npm pkg set scripts.test="vitest run"     # set up Vitest: references/testing.md
echo 24 > .nvmrc
```

## Commit hook

Set up husky and lint-staged (the `typescript` skill's `references/git-hooks.md`), with ESLint:

```bash
npm install -D husky lint-staged prettier eslint-config-prettier
```

```json
{
  "lint-staged": {
    "*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}": ["eslint --fix --no-warn-ignored", "prettier --write"],
    "*.{json,css,scss,md,html,yml,yaml}": "prettier --write"
  }
}
```

Run `npx prettier --write .` once before the first commit, so the CI format check starts clean.

In `eslint.config.mjs`, import `prettier` from `eslint-config-prettier/flat` and add it as the last config entry.

Add these entries too, so shared code cannot depend on features or routes:

```js
// inside defineConfig([...])
const boundaries = [
  {
    files: ["src/{components,lib,services}/**"],
    rules: { "no-restricted-imports": ["error", { patterns: ["**/features/**", "**/app/**"] }] },
  },
  {
    files: ["src/features/**"],
    rules: { "no-restricted-imports": ["error", { patterns: ["**/app/**"] }] },
  },
];
```

Spread it in with `...boundaries`.

## Layout

```
src/
├── app/
│   ├── [locale]/
│   │   ├── layout.tsx        # root layout (required)
│   │   ├── page.tsx
│   │   ├── error.tsx  not-found.tsx  loading.tsx
│   │   ├── (marketing)/      # route group, not in the URL
│   │   ├── login/page.tsx    # with sign-in (references/auth.md)
│   │   └── orders/
│   │       ├── page.tsx
│   │       ├── [id]/page.tsx
│   │       ├── actions.ts    # "use server"
│   │       └── _components/  # private to this route
│   ├── global-error.tsx  manifest.ts  favicon.ico  apple-icon.png
│   └── api/webhooks/route.ts
├── components/               # shared UI
├── i18n/                     # next-intl config and locales/
├── features/                 # domain logic, data access and shared domain components
├── lib/                      # utilities used across domains
├── test/                     # test helpers (references/testing.md)
└── proxy.ts
public/sw.js                  # service worker (references/pwa.md)
```

## Where code goes

- `app/` holds routing: pages, layouts, actions and route handlers. Keep them thin.
- A component used by one route goes in that route's `_components/`. Once a second route needs it, move it to `features/<domain>/components/`.
- Data access and domain rules go in `features/<domain>/`, never in `app/`.
- Dependencies point one way. `components/` and `lib/` never import from `features/` or `app/`, and `features/` never imports from `app/`.

## File conventions

| File | Purpose |
|---|---|
| `page.tsx` | makes a route public |
| `layout.tsx` | shared shell that persists across navigation |
| `loading.tsx` | Suspense fallback for the segment |
| `error.tsx` | error boundary (client component) |
| `not-found.tsx` | rendered by `notFound()` |
| `route.ts` | HTTP handler; cannot sit beside `page.tsx` |

## Error screens

Add both with the first pages. Without them a crash shows Next's English text.

```tsx
// src/app/[locale]/error.tsx
"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";

interface ErrorPageProps {
  error: Error & { digest?: string };
  retry: () => void;
}

export default function ErrorPage({ error, retry }: ErrorPageProps) {
  const t = useTranslations();

  useEffect(() => {
    console.error(error); // send to your error reporting
  }, [error]);

  return (
    <main role="alert">
      <h1>{t("something_went_wrong")}</h1>
      <button type="button" onClick={() => retry()}>
        {t("try_again")}
      </button>
    </main>
  );
}
```

`retry` is the prop name in the current Next.js 16; older versions pass `reset`.

```tsx
// src/app/global-error.tsx
"use client";

import messages from "@/i18n/locales/en.json";
import { routing } from "@/i18n/routing";

/** For errors in the root layout, where there is no translation provider. Uses the default language. */
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang={routing.defaultLocale}>
      <body>
        <h1>{messages.something_went_wrong}</h1>
        <button type="button" onClick={() => retry()}>
          {messages.try_again}
        </button>
      </body>
    </html>
  );
}
```

## Pages with params

```tsx
// src/app/[locale]/orders/[id]/page.tsx
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { getOrder } from "@/features/orders/data";
import { requireUser } from "@/lib/auth";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t("order_details") };
}

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const t = useTranslations();
  return (
    <Suspense fallback={<p>{t("loading")}</p>}>
      <OrderDetails params={params} />
    </Suspense>
  );
}

async function OrderDetails({ params }: { params: Promise<{ id: string }> }) {
  await requireUser(); // your auth helper (references/auth.md)
  const { id } = await params;
  const order = await getOrder(id);
  if (!order) notFound();

  return <h1>{order.title}</h1>;
}
```

With Cache Components, awaiting request data goes inside `<Suspense>` so the rest of the page can be prerendered.
