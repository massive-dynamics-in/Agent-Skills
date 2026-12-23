# Components and hooks

## Component shape

A feature keeps its types and schemas in `schema.ts`, so components, hooks and requests can share them:

```ts
// src/features/orders/schema.ts
import type { TFunction } from "i18next";
import { z } from "zod";

export const orderSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.enum(["pending", "paid"]),
});
export type Order = z.infer<typeof orderSchema>;

export const createOrderFormSchema = (t: TFunction) =>
  z.object({ title: z.string().trim().min(1, t("title_required")) });
export type OrderFormValues = z.infer<ReturnType<typeof createOrderFormSchema>>;
```

```tsx
// src/features/orders/components/OrderList.tsx
import { useTranslation } from "react-i18next";

import type { Order } from "../schema";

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

- Order inside a component: hooks, derived values, handlers, early returns, JSX. All hooks come before any early return.
- Type props with an `interface`; no `React.FC`.
- Stable ids as `key`, never the array index for lists that change.
- `ref` is a normal prop since React 19; `forwardRef` is not needed.
- Never define a component inside another component.
- `{count > 0 && <Badge />}`, not `{count && <Badge />}` (renders `0`).
- Prefer composition (`children`, slots) over many boolean props.

## Hooks

- Extract a hook when stateful logic is reused or obscures the markup.
- Custom hooks start with `use` and return a named object when there are more than two values.

## Effects

Effects synchronize with something outside React: subscriptions, timers, DOM APIs.

| Instead of an effect that... | Do |
|---|---|
| computes state from props | calculate during render |
| reacts to a user action | put it in the event handler |
| resets state when a prop changes | give the component a `key` |
| fetches data | use TanStack Query or a loader |

Every effect that subscribes or starts something returns a cleanup. Never disable the hooks dependency lint rule; restructure instead.

```ts
// src/hooks/useDebouncedValue.ts
import { useEffect, useState } from "react";

export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
```
