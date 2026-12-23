---
name: nodejs-nestjs
description: NestJS application development - modules, controllers, providers, dependency injection, validation, auth, guards, interceptors, exception filters, configuration and testing. Use when creating or changing a NestJS app, module, endpoint, guard or provider, or debugging dependency injection errors.
---

# NestJS

Use together with the `nodejs` and `typescript` skills.

If `conventions.md` exists in this folder, read it first. Its rules override this skill. (Delete the file to use community defaults.)

## Check the major version first

NestJS 12 ships ESM-only packages; new projects use ESM, Vitest and Standard Schema validation. NestJS 11 and earlier use CommonJS, Jest and `class-validator`. Read `package.json` and follow what the project uses. For APIs you are unsure of, check the docs index at https://docs.nestjs.com/llms.txt or the package's type definitions. If the project has its own `AGENTS.md`, read it.

## Rules

- Set up the husky pre-commit hook in new projects (`references/project-structure.md`).
- One module per domain. A module exports only what others need.
- Controllers handle HTTP; providers hold logic. Inject dependencies, never `new` them.
- Validate every input. Return response shapes, not database entities.
- A global guard: every route authenticates unless marked `@Public()`, and queries for a user's records include the owner.
- Throw Nest HTTP exceptions (or domain errors mapped by a filter).
- Declare each response with `@ApiSuccess`, so `/openapi.json` stays true to the code.
- Generate with the CLI (`nest g resource orders`) instead of hand-creating boilerplate.
- In ESM projects relative imports end in `.js`; use `import.meta.dirname`, not `__dirname`.
- Add packages by command (`npm install x`, `pnpm add x` or `yarn add x`, matching the lockfile), never by typing them into `package.json` and running a bare install.

## Structure

One folder per domain under `src/`, with `.module.ts`, `.controller.ts`, `.service.ts` and `dto/`; cross-cutting code in `common/`. Read `references/project-structure.md` before creating a file.

With `conventions.md`, a `.methods.ts` provider replaces the service, and code comes from `conventions-examples.md`.

## References

| Task | Read |
|---|---|
| Layout, modules, a full resource | `references/project-structure.md` |
| Guards, pipes, filters, config, database, security | `references/best-practices.md` |
| Unit and e2e tests | `references/testing.md` |
| Signup, login, refresh tokens | `references/auth.md` |
