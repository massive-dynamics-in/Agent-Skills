# Testing Next.js

| What | How |
|---|---|
| client components, sync server components | Vitest + Testing Library |
| data functions, validation | Vitest unit tests |
| async server components, routing, caching | Playwright end-to-end |

Vitest does not render async Server Components; cover them end to end.

## Vitest

`create-next-app` may pin an older `@types/node` than Vitest accepts; upgrade it in the same step if npm reports a peer conflict.

```bash
npm install -D @types/node@24
npm install -D vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/dom
```

```ts
// vitest.config.mts
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"] },
});
```

## Server actions

Test them as functions, mocking `next/cache` and your auth helper. Always include the unauthorized and invalid-input cases.

```ts
// src/app/orders/actions.test.ts
import { describe, expect, it, vi } from "vitest";
import { renameOrder } from "./actions";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn().mockResolvedValue({ id: "u1" }) }));

describe("renameOrder", () => {
  it("rejects an empty title", async () => {
    const form = new FormData();
    form.set("id", "1");
    form.set("title", " ");

    await expect(renameOrder({}, form)).resolves.toEqual({ error: "Enter a title" });
  });
});
```

## Playwright

```ts
// playwright.config.ts
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL: "http://localhost:3000" },
  webServer: {
    command: "npm run build && npm run start",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
  },
});
```
