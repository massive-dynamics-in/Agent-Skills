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

- Component testing style and network mocking: see the `react` skill's `references/testing.md`.
- Env values in tests: `vi.stubEnv("VITE_API_URL", "http://api.test")`.
- End-to-end: Playwright with `webServer: { command: "npm run build && npm run preview", url: "http://localhost:4173" }`, so tests run against the real build.
