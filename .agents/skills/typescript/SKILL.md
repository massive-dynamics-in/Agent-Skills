---
name: typescript
description: TypeScript language standards - tsconfig, strict typing, naming, coding style, type design, error typing, linting, formatting and husky commit hooks. Use when writing or reviewing any .ts or .tsx file, setting up or changing tsconfig/ESLint/Prettier, fixing type errors, or designing types, in frontend or backend code.
---

# TypeScript

The language baseline shared by every JS/TS skill in this repo. Framework skills add to it.

## Before writing code

1. Read `package.json`, `tsconfig*.json` and the lint config. The existing project wins over this skill.
2. Check the installed TypeScript major (`npx tsc -v`). Options differ between 5.x, 6.x and 7.x.

## Non-negotiable rules

- `strict: true`. Never loosen compiler options to silence an error.
- No `any`. Use `unknown` at boundaries and narrow it.
- No `as` casts to force a type, no `!` non-null assertions, no `@ts-ignore`. If truly unavoidable, use `@ts-expect-error` with a reason.
- Validate external data (HTTP, env, files, storage, third-party APIs) with a schema such as Zod, then infer the type from the schema.
- Named exports. Default exports only where a framework requires them.
- `import type` for type-only imports.
- Every new project gets a husky pre-commit hook that lints and formats staged files (`references/git-hooks.md`).
- Add packages by command (`npm install x`, `pnpm add x` or `yarn add x`, matching the lockfile), never by typing them into `package.json` and running a bare install.

## References

| Task | Read |
|---|---|
| Naming, style, type design, async, errors | `references/coding-style.md` |
| tsconfig, versions, ESLint, Prettier | `references/tooling.md` |
| Pre-commit hook with husky and lint-staged | `references/git-hooks.md` |

## Done means

Type check (`tsc --noEmit` or `tsc -b`), lint and tests all pass. Report anything you did not run.
