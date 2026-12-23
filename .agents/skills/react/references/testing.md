# Testing React (Vitest + Testing Library)

```bash
npm install -D vitest jsdom @testing-library/react @testing-library/dom @testing-library/user-event @testing-library/jest-dom msw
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
  });
});
```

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
  http.get("*/api/v1/orders", () => HttpResponse.json([{ id: "1", title: "Desk", status: "paid" }])),
);
```

Call `server.listen({ onUnhandledFrame: "error" })` in `beforeAll` (MSW 2 names this option `onUnhandledRequest`), `server.resetHandlers()` in `afterEach`, `server.close()` in `afterAll`.
