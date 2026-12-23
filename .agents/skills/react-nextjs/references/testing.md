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
npm install -D vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/dom axe-core
npm install server-only              # imported by server modules, resolved by Vitest
npm install -D @playwright/test && npx playwright install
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
// src/app/[locale]/orders/actions.test.ts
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

    await expect(renameOrder({}, form)).resolves.toEqual({ error: "title_required" });
  });
});
```

## Components with translations

Render inside the provider with the real messages, and look text up from them.

```tsx
// src/app/[locale]/orders/_components/RenameForm.test.tsx
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/i18n/locales/en.json";
import { violations } from "@/test/axe";
import { RenameForm } from "./RenameForm";

vi.mock("../actions", () => ({ renameOrder: vi.fn() }));

describe("RenameForm", () => {
  it("renders accessible, translated labels", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RenameForm id="1" />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("button", { name: messages.save })).toBeTruthy();
    expect(await violations()).toEqual([]);
  });
});
```

## Accessibility

```ts
// src/test/axe.ts
import axe from "axe-core";

/** The accessibility rules the rendered page breaks, one line each. */
export async function violations() {
  const results = await axe.run(document.body, {
    // jsdom draws nothing, so end-to-end tests check contrast. A component alone has no page landmarks.
    rules: { "color-contrast": { enabled: false }, region: { enabled: false } },
  });
  return results.violations.map((rule) => `${rule.id}: ${rule.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}
```

Assert it in the tests of forms and other interactive components, with errors showing. Automated checks find only some problems: still try the keyboard and a screen reader.

## Error screen

```tsx
// src/app/[locale]/error.test.tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/i18n/locales/en.json";
import ErrorPage from "./error";

describe("ErrorPage", () => {
  it("shows a translated message and retries", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const retry = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ErrorPage error={new Error("boom")} retry={retry} />
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: messages.try_again }));

    expect(screen.getByRole("heading", { name: messages.something_went_wrong })).toBeTruthy();
    expect(retry).toHaveBeenCalledOnce();
  });
});
```

## Playwright

```ts
// playwright.config.ts
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  // A trace is recorded on the first retry, so CI needs retries.
  retries: process.env.CI ? 2 : 0,
  use: { baseURL: "http://localhost:3000", trace: "on-first-retry" },
  webServer: {
    command: "npm run build && npm run start",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "tablet", use: { ...devices["iPad (gen 7)"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
```
