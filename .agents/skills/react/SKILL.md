---
name: react
description: React UI development in TypeScript - components, hooks, state management, data fetching, forms, sign-in, accessibility, performance and component testing. Use when building or reviewing any React component, hook, page, form, list or UI state, in Vite, Next.js or any other React setup.
---

# React

Shared React standards. Project setup and framework features belong to the `react-vite` or `react-nextjs` skill, whichever is present.

If `conventions.md` exists in this folder, read it first. Its rules override this skill. (Delete the file to use community defaults.)

## Rules

- **No hardcoded user-facing text, ever.** Every string goes through translations from the first screen, including placeholders, `aria-label`, `alt`, validation messages and errors.
- Function components and hooks. One component per file.
- Search for an existing component or hook before writing a new one.
- Derive during render. Do not store what can be computed, and do not use effects to sync state to state.
- Server data lives in a data layer (TanStack Query or framework loaders), not in `useState` plus `useEffect`.
- Every async view has loading, empty and error states.
- Every screen works on desktop, tablet and mobile. Design and check all three; none is an afterthought (`references/best-practices.md`).
- Semantic HTML, keyboard access and labelled controls are requirements, not polish.
- Follow the Rules of Hooks and keep components pure.
- Add packages and components by command (`npm install x` or `pnpm add x`, matching the lockfile; `npx shadcn@latest add button`), never by typing them into `package.json` or hand-writing the component.

## Structure

Code goes in `src/features/<domain>/` (`components/`, `hooks/`, `api.ts`, `schema.ts`); shared code in `components/`, `hooks/` and `lib/`. Components call hooks, hooks call the API layer, and shared code never imports from a feature.

Read `references/project-structure.md` before creating a file. A layout in `conventions.md`, or the project's existing one, wins.

## References

| Task | Read |
|---|---|
| Folder layout, naming | `references/project-structure.md` |
| Components, hooks, coding style | `references/coding-style.md` |
| State, data, forms, performance, accessibility | `references/best-practices.md` |
| Translations (any task that shows text) | `references/i18n.md` |
| Sign-in, tokens, session renewal | `references/auth.md` |
| Component, hook and accessibility tests | `references/testing.md` |

## Done means

Type check, lint and tests pass, no string is hardcoded in the UI, and the UI was checked in a browser when one is available. Say so if it was not.
