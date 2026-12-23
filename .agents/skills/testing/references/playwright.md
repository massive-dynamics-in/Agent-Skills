# Playwright

```bash
npm init playwright@latest
npx playwright test
npx playwright test --ui
npx playwright show-report
```

```ts
// e2e/login.spec.ts
import { expect, test } from "@playwright/test";

test("a user can sign in", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("ada@example.com");
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD ?? "");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});
```

## Accessibility

```bash
npm install -D @axe-core/playwright
```

```ts
// e2e/accessibility.spec.ts
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("the sign-in page meets WCAG AA", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();

  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();

  expect(results.violations).toEqual([]);
});
```

Add one for each screen, and for states such as an open dialog. It runs in every project, so all three sizes are checked.

## Rules

- Locate by role, label or text; `data-testid` as a fallback; no CSS or XPath chains.
- Use web-first assertions (`await expect(locator).toBeVisible()`); never `waitForTimeout`.
- Sign in once in a setup project and reuse `storageState`; keep that file out of git.
- Seed data through the API, not the UI.
- Each test runs alone and in parallel.
- Stub third-party services with `page.route`.
- In CI: `trace: "on-first-retry"`, upload the report, install browsers with `npx playwright install --with-deps`.

Set `baseURL` and `webServer` in `playwright.config.ts`, and run web journeys at all three sizes (this is for Vite; for Next.js use port 3000 and `npm run start`):

```ts
// playwright.config.ts
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  // A trace is recorded on the first retry, so CI needs retries.
  retries: process.env.CI ? 2 : 0,
  use: { baseURL: "http://localhost:4173", trace: "on-first-retry" },
  webServer: {
    command: "npm run build && npm run preview",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "tablet", use: { ...devices["iPad (gen 7)"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
```
