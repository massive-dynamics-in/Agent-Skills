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

The shared client lives in `lib/`, each feature's requests in its `api.ts`, and hooks call those.

```ts
// src/lib/api.ts
import { env } from "./env"; // exports apiUrl, read from the framework's public env variable

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${env.apiUrl}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!res.ok) throw new Error(`Request failed with ${res.status}`);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
```

Validate responses with Zod when you do not control the API.

```ts
// src/features/orders/api.ts
import { api } from "@/lib/api";
import type { Order } from "./schema";

export const listOrders = (page: number, signal: AbortSignal) =>
  api<Order[]>(`/orders?page=${page}`, { signal });

export const createOrder = (input: { title: string }) =>
  api<Order>("/orders", { method: "POST", body: JSON.stringify(input) });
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

## Security

- React escapes text. Never use `dangerouslySetInnerHTML` with unsanitized input.
- Validate URL schemes before putting user input in `href`.
- Nothing secret belongs in client code.

## Error boundaries

Wrap routes (and risky widgets) in an error boundary with a retry action. Report errors to your monitoring tool.
