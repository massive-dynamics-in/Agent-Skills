# Config, env, performance, deployment

## Environment variables

- Files: `.env`, `.env.local` (ignored), `.env.production`, plus a committed `.env.example`.
- Only `VITE_*` reaches the browser, and everything that reaches the browser is public.
- Values are baked in at build time. For one image across environments, load a runtime config file instead.

```ts
// src/lib/env.ts
import { z } from "zod";

const parsed = z
  .object({ VITE_API_URL: z.string().min(1).default("/api/v1") })
  .parse(import.meta.env);

export const env = { apiUrl: parsed.VITE_API_URL };
```

```ts
// src/vite-env.d.ts
/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
}
```

## Performance

- Route-level lazy loading first; lazy-load heavy widgets (charts, editors) too.
- Inspect the bundle before splitting by hand.
- Import only what you use; avoid large libraries where a platform API works.
- Imported assets get hashed names; files in `public/` do not.
- Handle the `vite:preloadError` event so users recover after a new deploy removes old chunks.

## Deployment

```bash
npm run build      # outputs dist/
npm run preview    # local check of the build
```

- Static host or CDN with a fallback to `index.html` for client routes.
- Cache `assets/*` for a year (`immutable`); never cache `index.html`, `sw.js`, `registerSW.js` or `manifest.webmanifest`, or updates do not reach users.
- Set security headers at the host: a Content Security Policy, HSTS, `X-Content-Type-Options` and frame restrictions. The nginx config in the `devops` skill's `references/docker.md` has them; a static host takes the same values in its own format.
- The dev server and `preview` are not production servers.

## Common problems

| Symptom | Cause |
|---|---|
| env value is `undefined` | missing `VITE_` prefix, or dev server not restarted |
| 404 on refresh in production | no SPA fallback |
| type errors pass dev but fail build | Vite skips type checking; run `npm run typecheck` |
| CORS errors in dev | use `server.proxy` |
