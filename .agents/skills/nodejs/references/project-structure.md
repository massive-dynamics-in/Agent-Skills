# Node.js project structure

## Layout

```
.
├── src/
│   ├── server.ts          # entry: start, signals, shutdown
│   ├── app.ts             # build the app (no listen), so tests can import it
│   ├── config/env.ts      # the only reader of process.env
│   ├── routes/            # transport: URL to handler
│   ├── controllers/       # request in, response out
│   ├── services/          # business logic, framework-free
│   ├── repositories/      # data access (or models/)
│   ├── schemas/           # Zod schemas and inferred types
│   ├── middlewares/
│   ├── jobs/              # queues and scheduled work
│   └── utils/             # small, pure, domain-free helpers
├── tests/
│   ├── unit/
│   └── integration/
├── .env.example
├── .nvmrc
├── package.json
├── tsconfig.json
└── tsconfig.build.json
```

Create a folder when its first file appears, not before.

## Dependency direction

`routes -> controllers -> services -> repositories`. Lower layers never import upper ones. Services know nothing about HTTP, so jobs and scripts can reuse them.

For large codebases, group by domain first (`src/modules/orders/{routes,controller,service,schema}.ts`) and keep the same layering inside each module. Pick one approach per project.

## New project

```bash
npm init -y
npm pkg set type=module engines.node=">=24"
npm install zod pino
npm install -D typescript@~6.0 @types/node@24 tsx vitest pino-pretty
npm pkg set scripts.dev="tsx watch --env-file=.env src/server.ts"
npm pkg set scripts.build="tsc -p tsconfig.build.json"
npm pkg set scripts.start="node dist/server.js"
npm pkg set scripts.typecheck="tsc --noEmit"
npm pkg set scripts.test="vitest run"
```

`.gitignore`: `node_modules`, `dist`, `coverage`, `.env`.

## File naming

kebab-case files. One domain name repeated across layers: `routes/users.ts`, `controllers/users.ts`, `services/users.ts`, `schemas/users.ts`.
