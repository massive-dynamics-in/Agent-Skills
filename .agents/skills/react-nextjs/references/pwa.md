# PWA

Set up when scaffolding, after translations: the app is installable and shows a translated page when it is offline. Next.js writes the manifest; the service worker is a small file of your own.

## Icons

Save the logo as `public/logo.svg` (square; until there is one, copy one of the template's SVGs in `public/` and say it is a placeholder). Then:

```bash
npm install -D @vite-pwa/assets-generator
npx pwa-assets-generator --preset minimal-2023 public/logo.svg
mv public/favicon.ico src/app/favicon.ico
mv public/apple-touch-icon-180x180.png src/app/apple-icon.png
```

The generator is a standalone tool despite its name. Next.js adds the link tags for the two icons in `app/`; a `favicon.ico` in both `public/` and `app/` is an error.

## Manifest

Set the app's real name and colours.

```ts
// src/app/manifest.ts
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "My App",
    short_name: "My App",
    start_url: "/",
    display: "standalone",
    theme_color: "#ffffff",
    background_color: "#ffffff",
    icons: [
      { src: "/pwa-64x64.png", sizes: "64x64", type: "image/png" },
      { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
      { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png" },
      { src: "/maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
```

## Service worker

```js
// public/sw.js
const CACHE = "app-v1"; // change the name to drop everything cached before
const locale = new URL(self.location.href).searchParams.get("locale");
const OFFLINE_URL = `/${locale}/offline`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(OFFLINE_URL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await (await caches.open(CACHE)).put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // Pages are always fetched fresh. Offline, show the offline page.
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
  } else if (url.pathname.startsWith("/_next/static/")) {
    // Built files have hashed names, so a cached copy is never stale.
    event.respondWith(cacheFirst(request));
  }
});
```

Pages and API responses are never cached: they can hold one user's data.

```tsx
// src/components/common/ServiceWorker.tsx
"use client";

import { useLocale } from "next-intl";
import { useEffect } from "react";

export function ServiceWorker() {
  const locale = useLocale();

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register(`/sw.js?locale=${locale}`, { updateViaCache: "none" });
  }, [locale]);

  return null;
}
```

Render `<ServiceWorker />` in `src/app/[locale]/layout.tsx`, inside `NextIntlClientProvider`.

```tsx
// src/app/[locale]/offline/page.tsx
import { useTranslations } from "next-intl";

export default function OfflinePage() {
  const t = useTranslations();
  return <h1>{t("offline")}</h1>;
}
```

## Check it

`npm run build && npm run start`, open the app, then reload with the network off in the browser's developer tools: the offline page appears. The service worker is not registered in `npm run dev`, and needs HTTPS in production. Do not let a CDN or proxy cache `sw.js` for long, or updates do not reach users.
