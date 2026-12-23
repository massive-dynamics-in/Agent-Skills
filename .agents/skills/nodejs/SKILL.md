---
name: nodejs
description: Node.js backend standards - project structure, configuration, env validation, logging, error handling, async and performance, graceful shutdown, scripts and testing. Use when building or reviewing any Node.js service, CLI, worker or script, whatever the web framework, and when starting a new Node backend.
---

# Node.js

Runtime baseline for backend code. Framework skills (Express, NestJS) build on it.

## Stack defaults

- Node.js LTS (24 or newer). Pin it in `.nvmrc` and `package.json` `engines`.
- ESM (`"type": "module"`) with TypeScript.
- Zod for validation, Pino for logs, Vitest for tests.
- Call other services with axios (`references/best-practices.md`, "Outbound calls").
- Prefer built-ins: `node:crypto`, `node:fs/promises`, `--env-file`, `--watch`, `AbortSignal.timeout`.

## Rules

- Read `process.env` in one place only, validate it at startup, and fail fast.
- Never block the event loop in request paths (no `*Sync`, no heavy CPU loops).
- Every outbound call has a timeout.
- Log structured JSON to stdout; never log secrets, tokens or passwords.
- Handle `SIGTERM`/`SIGINT` and shut down cleanly.
- Operational errors are typed and handled; programmer errors crash and restart.
- New projects lint and format on every commit (husky).
- Add packages by command (`npm install x`, `pnpm add x` or `yarn add x`, matching the lockfile), never by typing them into `package.json` and running a bare install.

## Structure

Entry points, then `routes/` -> `controllers/` -> `services/` -> `repositories/`; a lower layer never imports a higher one. Read `references/project-structure.md` before creating a file. A framework skill's conventions, or the project's existing layout, win.

## References

| Task | Read |
|---|---|
| Folder layout, naming, new project setup | `references/project-structure.md` |
| Env, logging, errors, shutdown | `references/runtime.md` |
| Async, performance, streams, jobs | `references/best-practices.md` |
| Writing tests | `references/testing.md` |

## Done means

`npm run typecheck`, `npm run lint` and `npm test` pass, new env vars are in `.env.example`, and you have said what was not verified.
