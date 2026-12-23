# Testing React (Vitest + Testing Library)

```bash
npm install -D vitest jsdom @testing-library/react @testing-library/dom @testing-library/user-event @testing-library/jest-dom msw axe-core
```

```ts
// src/test/setup.ts
import "@testing-library/jest-dom/vitest";
import "../i18n";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);
```

Set `environment: "jsdom"` and `setupFiles: ["./src/test/setup.ts"]` in the Vitest config.

## Component test

```tsx
// src/features/orders/components/OrderForm.test.tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { violations } from "@/test/axe";
import { OrderForm } from "./OrderForm";

describe("OrderForm", () => {
  it("submits the entered title", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<OrderForm onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText(i18n.t("title")), "Desk");
    await user.click(screen.getByRole("button", { name: i18n.t("save") }));

    expect(onSubmit).toHaveBeenCalledWith({ title: "Desk" }, expect.anything());
  });

  it("shows a validation message and does not submit", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<OrderForm onSubmit={onSubmit} />);

    await user.click(screen.getByRole("button", { name: i18n.t("save") }));

    expect(await screen.findByText(i18n.t("title_required"))).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(await violations()).toEqual([]); // with the error showing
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

Assert `expect(await violations()).toEqual([])` in the tests of forms, dialogs and other interactive components, in the state that is hardest to get right (errors showing, dialog open). Automated checks find only some problems: still try the keyboard and a screen reader.

## Rules

- Test what the user sees and does, not internal state or class names.
- Look up text with `i18n.t(...)`, so wording changes do not break tests.
- Query priority: `getByRole`, `getByLabelText`, `getByText`; `getByTestId` last.
- `findBy...` for things that appear later; `queryBy...` to assert absence.
- Mock the network with MSW, not your own hooks.
- Wrap components needing providers in a shared `renderWithProviders` with a fresh `QueryClient` (`retry: false`) per test.
- Avoid large snapshot tests.
- Critical flows also get an end-to-end test.

## Network mocking

```ts
// src/test/server.ts
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";

export const server = setupServer(
  http.get("*/api/v1/orders", () =>
    HttpResponse.json({
      success: true,
      data: [{ id: "1", title: "Desk", status: "paid" }],
      meta: { page: 1, limit: 20, total: 1 },
    }),
  ),
);
```

```ts
// src/lib/api.test.ts
import { http, HttpResponse } from "msw";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { server } from "@/test/server";
import { api, apiPage, ApiError } from "./api";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("API client", () => {
  it("returns one page with its totals", async () => {
    const page = await apiPage<{ title: string }>("/orders", { params: { page: 1 } });

    expect(page.data).toMatchObject([{ title: "Desk" }]);
    expect(page.meta).toEqual({ page: 1, limit: 20, total: 1 });
  });

  it("throws the server's error code", async () => {
    const body = { success: false, error: { code: "NOT_FOUND", message: "Order not found" } };
    server.use(http.get("*/api/v1/orders/9", () => HttpResponse.json(body, { status: 404 })));

    const failed = api("/orders/9");

    await expect(failed).rejects.toBeInstanceOf(ApiError);
    await expect(failed).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
});
```

Call `server.listen({ onUnhandledFrame: "error" })` in `beforeAll` (MSW 2 names this option `onUnhandledRequest`), `server.resetHandlers()` in `afterEach`, `server.close()` in `afterAll`.
