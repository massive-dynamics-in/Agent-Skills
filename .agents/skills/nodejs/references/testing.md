# Node.js testing (Vitest)

## What to test

| Level | Target | Notes |
|---|---|---|
| Unit | services, utils | fast, no network or database |
| Integration | routes through the real app | real middleware and validation |
| E2E | a few critical journeys | against a running stack |

For each behaviour cover the success path, invalid input, not found, permission denied, and one failure of a dependency. A bug fix starts with a test that fails.

## Config

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    env: { NODE_ENV: "test", LOG_LEVEL: "silent" },
    restoreMocks: true,
    coverage: { provider: "v8", include: ["src/**"] },
  },
});
```

## Style

```ts
// tests/unit/errors.test.ts
import { describe, expect, it, vi } from "vitest";
import { notFound } from "../../src/utils/errors.js";

describe("notFound", () => {
  it("builds a 404 AppError", () => {
    expect(notFound("No such order")).toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
});

describe("retry timing", () => {
  it("uses fake timers instead of sleeping", async () => {
    vi.useFakeTimers();
    const done = vi.fn();
    setTimeout(done, 60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(done).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});
```

## Rules

- Test names describe behaviour: `"rejects an expired token"`.
- Arrange, act, assert. One behaviour per test.
- Mock only at process boundaries (network, time, randomness, third-party SDKs). Prefer passing a fake dependency over `vi.mock`.
- `vi.mock` belongs at the top level of a file.
- `await` every async assertion: `await expect(promise).rejects.toThrow()`.
- Tests are independent and order-free; no shared mutable fixtures.
- No real third-party calls. No `setTimeout` sleeps.
- Never point tests at a development or production database.

## Zero-dependency option

Small libraries and scripts can use `node:test` with `node:assert/strict` and run via `node --test`. Do not mix both runners in one project.
