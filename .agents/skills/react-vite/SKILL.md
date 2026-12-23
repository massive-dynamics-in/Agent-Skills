---
name: react-vite
description: Vite single-page applications with React and TypeScript - project setup, folder structure, routing, protected routes, env variables, build configuration, performance, deployment and testing. Use when starting a Vite or client-side React app, editing vite.config.ts, setting up routing, or fixing Vite build or dev server issues.
---

# Vite (React SPA)

Use together with the `react` and `typescript` skills. Choose Vite for client-rendered apps (dashboards, internal tools, apps behind login). If the project needs SEO or server rendering, a framework such as Next.js fits better.

## Rules

- **No hardcoded user-facing text.** Set up translations when scaffolding (see the `react` skill's `references/i18n.md`).
- Scaffold with the CLI; keep the generated config and add to it.
- Set up the husky pre-commit hook when scaffolding (`references/project-structure.md`).
- Client env variables start with `VITE_` and are public. No secrets.
- Lazy-load routes.
- Set the app up as a PWA when scaffolding: installable, with icons and a service worker (`references/project-structure.md`, "PWA").
- Vite does not type-check. Keep `tsc` in the build script.
- Add packages and components by command (`npm install x` or `pnpm add x`, matching the lockfile; `npx shadcn@latest add button`), never by typing them into `package.json` or hand-writing the component.
- Every screen works on desktop, tablet and mobile (the `react` skill's `references/best-practices.md`, "Responsive layout").

## Structure

`src/main.tsx` and `router.tsx` wire the app, `pages/` and `layouts/` compose screens, and feature code follows the `react` skill. Read `references/project-structure.md` before creating a file.

## References

| Task | Read |
|---|---|
| Setup, layout, routing, PWA | `references/project-structure.md` |
| Sign-in page, protected routes | `references/auth.md` |
| Config, env, performance, deployment | `references/best-practices.md` |
| Test setup | `references/testing.md` |

Vite 8 builds with Rolldown: custom bundler options go in `build.rolldownOptions`. Check the installed major before editing config.
