# TypeScript coding style

## Naming

| Thing | Convention | Example |
|---|---|---|
| Variables, functions | camelCase | `getUser`, `retryCount` |
| Types, interfaces, classes, components | PascalCase, no `I` prefix | `User`, `OrderStatus` |
| True constants | UPPER_SNAKE_CASE | `MAX_PAGE_SIZE` |
| Booleans | `is` / `has` / `can` / `should` | `isActive`, `hasAccess` |
| Files | follow the framework; otherwise kebab-case | `order-items.ts` |

Name by meaning, not by type: `users`, not `userArray`.

## Type design

- `interface` for object shapes that may be extended; `type` for unions, intersections and mapped types.
- Prefer union literals over `enum`: `type Role = "admin" | "member"`. Enums emit runtime code and break type stripping.
- Need the values at runtime too:
  ```ts
  export const ROLES = ["admin", "member"] as const;
  export type Role = (typeof ROLES)[number];
  ```
- Model states as discriminated unions so impossible combinations cannot be written:
  ```ts
  type Request<T> =
    | { status: "loading" }
    | { status: "error"; error: Error }
    | { status: "success"; data: T };
  ```
- Check exhaustiveness in switches: `default: { const unreachable: never = value; return unreachable; }`
- Derive, do not repeat: `Pick`, `Omit`, `Partial`, `ReturnType`, `z.infer`.
- Use `satisfies` to check a value against a type without widening it.
- Keep generics few and meaningful. A type parameter used once is usually unnecessary.
- `readonly` for data that must not be mutated.

## Functions

- Annotate the parameters and return type of exported functions; let locals be inferred.
- More than two or three parameters, or any boolean parameter: pass one options object.
- Return early instead of nesting. One function, one job.
- Prefer pure functions; isolate I/O.

## Modules

- One clear responsibility per file.
- No circular imports. Avoid barrel `index.ts` files that re-export whole folders (they hide cycles and slow builds).
- No side effects at import time, except in entry points.

## Async

- `async`/`await`, not `.then` chains.
- Never leave a promise floating: `await` it, return it, or `void` it with a `.catch`.
- Independent work runs together with `Promise.all`; use `Promise.allSettled` when partial failure is acceptable. Bound concurrency for large lists.
- No `await` inside `forEach`. Use `for...of` or `Promise.all(items.map(...))`.
- Pass an `AbortSignal` to anything that can hang: `AbortSignal.timeout(5000)`.

## Errors

- Throw `Error` subclasses, never strings. Keep the cause: `new Error("Failed to load order", { cause: err })`.
- `catch (err)` is `unknown`: narrow with `instanceof` before use.
- Catch only where you can handle, translate or add context. Never swallow silently.

## Null handling

- Use `??` and `?.`. Do not use `||` for defaults when `0`, `""` or `false` are valid values.
- Prefer `undefined` for absence in your own code; accept `null` where APIs and databases return it.

## Comments

Explain why, not what. Add TSDoc to exported APIs whose contract is not obvious from the signature.
