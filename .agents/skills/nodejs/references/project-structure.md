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

`routes -> controllers -> services -> repositories`. Lower layers never import upper ones, and the lint config below fails when they do. Services know nothing about HTTP, so jobs and scripts can reuse them.

For large codebases, group by domain first (`src/modules/orders/{routes,controller,service,schema}.ts`) and keep the same layering inside each module. Pick one approach per project.

## New project

```bash
npm init -y
npm pkg set type=module engines.node=">=24"
echo 24 > .nvmrc
npm install zod pino
npm install -D typescript@~6.0 @types/node@24 tsx vitest pino-pretty
npm pkg set scripts.dev="tsx watch --env-file=.env src/server.ts"
npm pkg set scripts.build="tsc -p tsconfig.build.json"
npm pkg set scripts.start="node dist/server.js"
npm pkg set scripts.typecheck="tsc --noEmit"
npm pkg set scripts.test="vitest run"
npm install -D eslint @eslint/js typescript-eslint eslint-config-prettier
npm pkg set scripts.lint="eslint ."
```

`.gitignore`: `node_modules`, `dist`, `coverage`, `.env`.

```js
// eslint.config.mjs
import js from "@eslint/js";
import prettier from "eslint-config-prettier/flat";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["dist", "coverage"]),
  {
    files: ["**/*.ts"],
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["*.config.ts"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    // Allows async functions that implement an async contract without awaiting yet.
    rules: { "@typescript-eslint/require-await": "off" },
  },
  {
    // Layers below the controllers never depend on HTTP code.
    files: ["src/{services,methods,repositories,models}/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["express", "**/routes/*", "**/controllers/*", "**/middlewares/*"],
              message: "This layer must not depend on HTTP code.",
            },
          ],
        },
      ],
    },
  },
  {
    // Response bodies are `any` in HTTP tests.
    files: ["tests/**/*.ts", "**/*.test.ts"],
    rules: { "@typescript-eslint/no-unsafe-member-access": "off" },
  },
  prettier,
);
```

Then `git init` and set up the commit hook (the `typescript` skill's `references/git-hooks.md`).

## File naming

kebab-case files. One domain name repeated across layers: `routes/users.ts`, `controllers/users.ts`, `services/users.ts`, `schemas/users.ts`.
