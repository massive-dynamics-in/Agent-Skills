# Code in the conventions layout

Companion to `conventions.md`. These replace the matching files in `references/`; the other examples are used as they are, under kebab-case names.

## Services

```ts
// src/services/http.ts
import { env } from "@/lib/env"; // exports apiUrl, read from the framework's public env variable

/** The `api-design` shapes. Keys inside `data` and `meta` are the backend's own. */
export interface Success<T, M = object> {
  success: true;
  data: T;
  meta: M;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
}

interface Failure {
  success: false;
  error: { code: string; message: string };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(`Request failed with ${status} ${code}`);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function request<T, M>(path: string, init?: RequestInit): Promise<Success<T, M>> {
  const res = await fetch(`${env.apiUrl}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (res.status === 204) return { success: true, data: undefined as T, meta: {} as M };
  const body = (await res.json().catch(() => null)) as Success<T, M> | Failure | null;
  if (!res.ok || !body?.success) {
    throw new ApiError(res.status, body?.success === false ? body.error.code : "UNKNOWN");
  }
  return body;
}

/** The record from a successful call. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request<T, object>(path, init)).data;
}

/** One page of a list, with its totals in `meta`. */
export function apiPage<T>(path: string, init?: RequestInit) {
  return request<T[], PageMeta>(path, init);
}
```

`ApiError.code` is what the UI translates; the server's `message` is for developers. Validate responses with the schemas when you do not control the API.

```ts
// src/services/order.schema.ts
import { z } from "zod";

export const orderSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.enum(["pending", "paid"]),
});
export type Order = z.infer<typeof orderSchema>;
```

```ts
// src/services/order.service.ts
import type { Order } from "./order.schema";
import { api, apiPage } from "./http";

export const listOrders = (page: number, signal: AbortSignal) =>
  apiPage<Order>(`/orders?page=${page}`, { signal });

export const createOrder = (input: { title: string }) =>
  api<Order>("/orders", { method: "POST", body: JSON.stringify(input) });
```

```ts
// src/services/http.test.ts
import { http, HttpResponse } from "msw";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { server } from "@/test/server";
import { api, apiPage, ApiError } from "./http";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("API client", () => {
  it("returns one page with its totals", async () => {
    const page = await apiPage<{ title: string }>("/orders?page=1");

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

## Feature

A feature's `schema.ts` holds only what the user types.

```ts
// src/features/orders/schema.ts
import type { TFunction } from "i18next";
import { z } from "zod";

export const createOrderFormSchema = (t: TFunction) =>
  z.object({ title: z.string().trim().min(1, t("title_required")) });
export type OrderFormValues = z.infer<ReturnType<typeof createOrderFormSchema>>;
```

```ts
// src/features/orders/hooks/use-orders.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createOrder, listOrders } from "@/services/order.service";

export function useOrders(page: number) {
  return useQuery({
    queryKey: ["orders", { page }],
    queryFn: ({ signal }) => listOrders(page, signal),
  });
}

export function useCreateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createOrder,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["orders"] }),
  });
}
```

```tsx
// src/features/orders/components/order-list.tsx
import { useTranslation } from "react-i18next";

import type { Order } from "@/services/order.schema";

interface OrderListProps {
  orders: Order[];
  onSelect: (id: string) => void;
}

export function OrderList({ orders, onSelect }: OrderListProps) {
  const { t } = useTranslation();
  if (orders.length === 0) return <p>{t("no_orders")}</p>;

  return (
    <ul>
      {orders.map((order) => (
        <li key={order.id}>
          <button type="button" onClick={() => onSelect(order.id)}>
            <span>{order.title}</span> <span>{t(`STATUS.${order.status}`)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
```

## Entry (Vite)

```tsx
// src/main.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { ThemeProvider } from "@/components/theme-provider";
import "./i18n";
import { router } from "./router";
import "./index.css";

const queryClient = new QueryClient();
const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
```
