---
name: react-nextjs
description: Next.js App Router development - project structure, server and client components, data fetching, caching and Cache Components, server actions, route handlers, proxy, sign-in, metadata, security, deployment and testing. Use when creating or changing a Next.js app, page, layout, route handler or server action, or debugging rendering, hydration or caching behaviour.
---

# Next.js (App Router)

Use together with the `react` and `typescript` skills.

## Read the installed version's docs first

Next.js changes APIs between majors. The package ships its documentation in `node_modules/next/dist/docs/`; read the relevant page before writing code, and follow the project's `AGENTS.md` if present. Do not rely on memory for caching APIs. This skill describes Next.js 16.

## Rules

- **No hardcoded user-facing text**, including metadata and server action errors. Set up `next-intl` before the first page.
- Set the app up as a PWA when scaffolding: installable, with icons and an offline page (`references/pwa.md`).
- Send the security headers, including a Content Security Policy, from the start (`references/best-practices.md`, "Security").
- Set up the husky pre-commit hook when scaffolding (`references/project-structure.md`).
- Server Components by default. Add `"use client"` only for state, effects, events or browser APIs, as low in the tree as possible.
- `params`, `searchParams`, `cookies()` and `headers()` are async.
- Every server action and route handler authenticates, authorizes and validates. They are public endpoints.
- Secrets stay in server code; only `NEXT_PUBLIC_*` reaches the browser.
- Request interception is `proxy.ts` (formerly `middleware.ts`).
- Add packages and components by command (`npm install x` or `pnpm add x`, matching the lockfile; `npx shadcn@latest add button`), never by typing them into `package.json` or hand-writing the component.
- Every screen works on desktop, tablet and mobile (the `react` skill's `references/best-practices.md`, "Responsive layout").

## Structure

`src/app/` is routing only, route-private components go in `_components/`, domain logic and data access in `src/features/<domain>/`, shared code in `components/` and `lib/`. Read `references/project-structure.md` before creating a file.

## References

| Task | Read |
|---|---|
| Layout and file conventions | `references/project-structure.md` |
| Translations (set up first) | `references/i18n.md` |
| Installable app, offline page | `references/pwa.md` |
| Sign-in against an API, protected pages | `references/auth.md` |
| Data, caching, mutations, security, performance | `references/best-practices.md` |
| Tests | `references/testing.md` |

## Done means

`npm run build` succeeds (it catches rendering and caching errors that dev does not), and lint, type check and tests pass.
