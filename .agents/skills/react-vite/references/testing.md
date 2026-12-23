# Test setup for Vite apps

Vitest reuses the Vite config.

```ts
// vitest.config.ts
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
  },
});
```

```bash
npm pkg set scripts.test="vitest run" scripts.test:watch="vitest"
```

The router's error screen shows translated text:

```tsx
// src/pages/ErrorPage.test.tsx
import { render, screen } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { ErrorPage } from "./ErrorPage";

function Broken(): never {
  throw new Error("boom");
}

describe("ErrorPage", () => {
  it("replaces a route that crashed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); // React reports the caught error
    const router = createMemoryRouter([{ path: "/", Component: Broken, ErrorBoundary: ErrorPage }]);
    render(<RouterProvider router={router} />);

    expect(await screen.findByRole("heading", { name: i18n.t("something_went_wrong") })).toBeInTheDocument();
  });
});
```

- Component testing style and network mocking: see the `react` skill's `references/testing.md`.
- Env values in tests: `vi.stubEnv("VITE_API_URL", "http://api.test")`.
- End-to-end: Playwright with `webServer: { command: "npm run build && npm run preview", url: "http://localhost:4173" }`, so tests run against the real build.
