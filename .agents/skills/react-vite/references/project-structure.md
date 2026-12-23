# Setup, layout and routing

```bash
npm create vite@latest my-app -- --template react-ts
cd my-app
npm install
npm install react-router @tanstack/react-query
npm install i18next react-i18next i18next-browser-languagedetector
npm install zod react-hook-form @hookform/resolvers
npm pkg set scripts.typecheck="tsc -b"
echo 24 > .nvmrc
```

Set up `src/i18n/` before the first screen (the `react` skill's `references/i18n.md`), and replace the starter page's text and the `<title>` in `index.html`.

## Commit hook

Set up husky and lint-staged (the `typescript` skill's `references/git-hooks.md`). The template lints with Oxlint:

```json
{
  "lint-staged": {
    "*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}": ["oxlint --fix", "prettier --write"],
    "*.{json,css,scss,md,html,yml,yaml}": "prettier --write"
  }
}
```

A project on ESLint, such as one from the shadcn template, uses `eslint --fix --no-warn-ignored` instead of `oxlint --fix`, plus `eslint-config-prettier` (the same reference).

The template does not create a git repository; run `git init` first. Run `npx prettier --write .` once before the first commit, so the CI format check starts clean.

## Import boundaries

Shared code must not depend on features or pages. With Oxlint, add to `.oxlintrc.json`, keeping what is there:

```json
{
  "overrides": [
    {
      "files": ["src/{components,hooks,lib,stores,services}/**"],
      "rules": {
        "no-restricted-imports": [
          "error",
          { "patterns": ["**/features/**", "**/pages/**", "**/layouts/**"] }
        ]
      }
    }
  ]
}
```

With ESLint, add to `eslint.config.js`:

```js
// inside defineConfig([...])
{
  files: ["src/{components,hooks,lib,stores,services}/**"],
  rules: { "no-restricted-imports": ["error", { patterns: ["**/features/**", "**/pages/**", "**/layouts/**"] }] },
},
```

## Layout

```
index.html
vite.config.ts
public/                  # copied as is
src/
├── main.tsx             # providers and router
├── router.tsx
├── layouts/
├── i18n/
├── pages/
├── features/  components/  hooks/  lib/  stores/   # see the react skill
└── index.css
```

## Path alias

Declare it once in tsconfig (`"paths": { "@/*": ["./src/*"] }`, in the root and app configs) and let Vite read it:

```ts
// vite.config.ts
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  server: {
    proxy: { "/api": "http://localhost:3000" },
  },
});
```

(`resolve.tsconfigPaths` is Vite 8; older versions use `resolve.alias`.) The dev proxy avoids CORS locally.

## Routing (React Router 7 and later)

```tsx
// src/router.tsx
import { createBrowserRouter } from "react-router";

export const router = createBrowserRouter([
  {
    path: "/",
    lazy: async () => ({ Component: (await import("./layouts/AppLayout")).AppLayout }),
    children: [
      { index: true, lazy: async () => ({ Component: (await import("./pages/HomePage")).HomePage }) },
      { path: "*", lazy: async () => ({ Component: (await import("./pages/NotFoundPage")).NotFoundPage }) },
    ],
  },
]);
```

```tsx
// src/pages/NotFoundPage.tsx
import { useTranslation } from "react-i18next";

export function NotFoundPage() {
  const { t } = useTranslation();
  return <p>{t("page_not_found")}</p>;
}
```

```tsx
// src/main.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import "./i18n";
import { router } from "./router";
import "./index.css";

const queryClient = new QueryClient();
const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
```

Route guards in the client are for user experience only; the API enforces access.
