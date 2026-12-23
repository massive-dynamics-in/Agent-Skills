# Code in the conventions layout

Companion to `conventions.md`. These replace the matching files in `references/`; the other examples are used as they are, under kebab-case names.

## Services

```ts
// src/services/http.ts
import axios, { type AxiosRequestConfig } from "axios";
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

/** The one HTTP client. `references/auth.md` adds sign-in to it. */
export const http = axios.create({ baseURL: env.apiUrl, timeout: 10_000 });

// Every failure reaches the caller as an ApiError; a cancelled request stays cancelled.
http.interceptors.response.use(undefined, (error: unknown) => {
  if (axios.isCancel(error) || !axios.isAxiosError<Partial<Failure>>(error)) throw error;
  const { response } = error;
  const code = response ? (response.data?.error?.code ?? "UNKNOWN") : "NETWORK";
  throw new ApiError(response?.status ?? 0, code);
});

/** The record from a successful call. */
export async function api<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return (await http.request<Success<T>>({ url, ...config })).data.data;
}

/** One page of a list, with its totals in `meta`. */
export async function apiPage<T>(url: string, config?: AxiosRequestConfig) {
  return (await http.request<Success<T[], PageMeta>>({ url, ...config })).data;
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
  apiPage<Order>("/orders", { params: { page }, signal });

export const createOrder = (input: { title: string }) =>
  api<Order>("/orders", { method: "POST", data: input });
```

```ts
// src/services/auth.service.ts
import { api, http } from "./http";
import { setAccessToken } from "./session";

export async function signIn(values: { email: string; password: string }) {
  const session = await api<{ accessToken: string }>("/auth/login", { method: "POST", data: values });
  setAccessToken(session.accessToken);
}

export async function signOut() {
  // Fails offline. The cookie is then still there, so the user is still signed in.
  await http.post("/auth/logout");
  setAccessToken(null);
}
```

For sign-in, follow `references/auth.md` with these changes:

- `lib/session.ts` and its test go in `services/`, and import from `./http`.
- `auth.service.ts` above replaces `features/auth/api.ts`; import `signIn` and `signOut` from `@/services/auth.service`.
- Import the session from `@/services/session` and `ApiError` from `@/services/http`, in the router too.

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
import "./lib/zod"; // first: it must run before any module creates a schema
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
