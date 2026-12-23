# Setup, layout and routing

```bash
npm create vite@latest my-app -- --template react-ts
cd my-app
npm install
npm install react-router @tanstack/react-query
npm install i18next react-i18next i18next-browser-languagedetector
npm install zod react-hook-form @hookform/resolvers
npm install -D vite-plugin-pwa @vite-pwa/assets-generator
npm pkg set scripts.typecheck="tsc -b"
echo 24 > .nvmrc
```

Set up `src/i18n/` before the first screen (the `react` skill's `references/i18n.md`), and replace the starter page's text and the `<title>` in `index.html`. Then make the app installable ("PWA" below).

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
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.ico", "apple-touch-icon-180x180.png"],
      manifest: {
        name: "My App",
        short_name: "My App",
        theme_color: "#ffffff",
        background_color: "#ffffff",
        display: "standalone",
        icons: [
          { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      // API calls go to the network: never answer them with the app shell.
      workbox: { navigateFallbackDenylist: [/^\/api\//] },
    }),
  ],
  resolve: { tsconfigPaths: true },
  server: {
    proxy: { "/api": "http://localhost:3000" },
  },
});
```

(`resolve.tsconfigPaths` is Vite 8; older versions use `resolve.alias`.) The dev proxy avoids CORS locally.

## PWA

The app is installable and its files load offline. `VitePWA` in the config above writes the manifest and the service worker at build time.

Save the logo as `public/logo.svg` (square; until there is one, copy the template's own icon, `public/favicon.svg` or `public/vite.svg`, and say it is a placeholder), then generate the icons:

```bash
npx pwa-assets-generator --preset minimal-2023 public/logo.svg
```

Set the app's real name and colours in the manifest, and add to the `<head>` of `index.html`:

```html
<link rel="icon" href="/favicon.ico" sizes="48x48" />
<link rel="apple-touch-icon" href="/apple-touch-icon-180x180.png" />
<meta name="theme-color" content="#ffffff" />
```

- Only the built files are cached. API responses are not: offline data is a separate decision, with its own rules for stale and private data.
- A new version is downloaded in the background and used from the next page load.
- Check it with `npm run build && npm run preview`; the service worker is off in `npm run dev`.
- It needs HTTPS in production.

## Routing (React Router 7 and later)

```tsx
// src/router.tsx
import { createBrowserRouter } from "react-router";
import { ErrorPage } from "./pages/ErrorPage";

export const router = createBrowserRouter([
  {
    path: "/",
    // Replaces the router's own English error screen, including when a lazy chunk fails to load.
    ErrorBoundary: ErrorPage,
    lazy: async () => ({ Component: (await import("./layouts/AppLayout")).AppLayout }),
    children: [
      { index: true, lazy: async () => ({ Component: (await import("./pages/HomePage")).HomePage }) },
      { path: "*", lazy: async () => ({ Component: (await import("./pages/NotFoundPage")).NotFoundPage }) },
    ],
  },
]);
```

```tsx
// src/pages/ErrorPage.tsx
import { useTranslation } from "react-i18next";

export function ErrorPage() {
  const { t } = useTranslation();
  return (
    <main role="alert">
      <h1>{t("something_went_wrong")}</h1>
      <button type="button" onClick={() => window.location.reload()}>
        {t("try_again")}
      </button>
    </main>
  );
}
```

```tsx
// src/pages/NotFoundPage.tsx
import { useTranslation } from "react-i18next";

export function NotFoundPage() {
  const { t } = useTranslation();
  return <p>{t("page_not_found")}</p>;
}
```

```ts
// src/lib/zod.ts
import { z } from "zod";

// The host's Content Security Policy forbids eval, which Zod otherwise tries (and the browser reports).
z.config({ jitless: true });
```

```tsx
// src/main.tsx
import "./lib/zod"; // first: it must run before any module creates a schema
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
