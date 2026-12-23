# State, data, forms, performance, accessibility

## Where state belongs

| State | Home |
|---|---|
| server data | TanStack Query or framework loaders |
| filters, page, sort, tab | URL search params |
| one component | `useState` / `useReducer` |
| a subtree | lift up, or context for rarely changing values |
| app-wide client state | a small store such as Zustand, with selectors |

Do not copy server data into a global store.

## Data fetching

Calls go through one axios client in `lib/`, each feature's requests live in its `api.ts`, and hooks call those. A project that already uses another client keeps it.

```bash
npm install axios @tanstack/react-query
```

```ts
// src/lib/api.ts
import axios, { type AxiosRequestConfig } from "axios";
import { env } from "./env"; // exports apiUrl, read from the framework's public env variable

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

/** The one HTTP client. `auth.md` adds sign-in to it. */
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

`ApiError.code` is what the UI translates; the server's `message` is for developers. Validate responses with Zod when you do not control the API.

```ts
// src/features/orders/api.ts
import { api, apiPage } from "@/lib/api";
import type { Order } from "./schema";

export const listOrders = (page: number, signal: AbortSignal) =>
  apiPage<Order>("/orders", { params: { page }, signal });

export const createOrder = (input: { title: string }) =>
  api<Order>("/orders", { method: "POST", data: input });
```

```ts
// src/features/orders/hooks/useOrders.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createOrder, listOrders } from "../api";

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

Every input to the request goes in the query key.

## Forms

```bash
npm install react-hook-form zod @hookform/resolvers
```

```tsx
// src/features/orders/components/OrderForm.tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { createOrderFormSchema, type OrderFormValues } from "../schema";

interface OrderFormProps {
  onSubmit: (values: OrderFormValues) => Promise<void>;
}

export function OrderForm({ onSubmit }: OrderFormProps) {
  const { t } = useTranslation();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<OrderFormValues>({
    resolver: zodResolver(createOrderFormSchema(t)),
    defaultValues: { title: "" },
  });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <label htmlFor="title">{t("title")}</label>
      <input id="title" aria-invalid={!!errors.title} aria-describedby="title-error" {...register("title")} />
      <p id="title-error" role="alert">
        {errors.title?.message}
      </p>
      <button type="submit" disabled={isSubmitting}>
        {t("save")}
      </button>
    </form>
  );
}
```

The server validates again; client validation is for feedback.

## Responsive layout

Design each screen for desktop, tablet and mobile together, and check all three before calling it done.

| Size | Check at | Typical layout |
|---|---|---|
| mobile | 360 px wide | one column, navigation in a drawer |
| tablet | 768 px | two columns where they help, collapsible sidebar |
| desktop | 1280 px and wider | full sidebar, denser tables, a maximum line length |

- Use fluid flex and grid layouts and the framework's breakpoints. No fixed pixel widths on containers.
- Tailwind's unprefixed classes apply to every size and `md:`, `lg:` add to them. That is only how the CSS is written: the wide layouts are designed, not stretched.
- Wide tables show fewer columns, scroll inside their own container or become cards on narrow screens. The page never scrolls sideways.
- Targets are at least 44 px for touch, and nothing depends on hover alone.

## Performance

- Measure with the React Profiler before optimizing.
- With React Compiler enabled, do not hand-write `useMemo`/`useCallback`. Without it, memoize only measured hot paths.
- Move state down so fewer components re-render.
- Lazy-load routes and heavy components; virtualize very long lists.
- Debounce search; use `useDeferredValue` or `startTransition` for expensive updates.
- Set image dimensions to prevent layout shift.

## Accessibility

- Native elements first: `button`, `a`, `label`, `nav`, `main`, headings in order.
- Every control has an accessible name; icon-only buttons get `aria-label`.
- Manage focus in dialogs and after navigation; never remove focus outlines without a replacement.
- Color is not the only signal; meet WCAG AA contrast.
- Check it in component and end-to-end tests (`references/testing.md`, the `testing` skill).

## Security

- React escapes text. Never use `dangerouslySetInnerHTML` with unsanitized input.
- Validate URL schemes before putting user input in `href`.
- Nothing secret belongs in client code.

## Error boundaries

Wrap routes (and risky widgets) in an error boundary with a translated message and a retry action; the framework's default screen is in English. Report errors to your monitoring tool.
