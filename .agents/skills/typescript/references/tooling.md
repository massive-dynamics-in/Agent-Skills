# TypeScript tooling

## Versions

- TypeScript 7 is the native (Go) compiler. It is much faster but removes long-deprecated options and, so far, does not offer the old JavaScript compiler API.
- Tools built on that API, notably `typescript-eslint`, need TypeScript 6.0 or lower. Check `npm view typescript-eslint peerDependencies` before choosing.
- Rule of thumb: using `typescript-eslint` means `typescript@~6.0`. Using Oxlint or Biome means TypeScript 7 is fine.
- Do not upgrade a project's TypeScript major unless asked.

## Removed or deprecated options

Do not add these to new configs: `baseUrl` (use `paths` on its own, with `./` prefixes), `moduleResolution: "node"`/`"node10"`, `target: "es5"`, `downlevelIteration`, `module: "amd"|"umd"|"system"`.

```json
{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }
```

## tsconfig for Node services (ESM)

`package.json` has `"type": "module"`; relative imports end in `.js`.

```json
// tsconfig.json
{
  "compilerOptions": {
    "target": "es2024",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "sourceMap": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["src", "tests"]
}
```

```json
// tsconfig.build.json
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "noEmit": false, "rootDir": "src", "outDir": "dist" },
  "include": ["src"]
}
```

## tsconfig for bundled frontends

Keep what the framework CLI generated. Ensure `strict: true`, `module: "esnext"`, `moduleResolution: "bundler"`, `noEmit: true`.

## Lint and format

- Use the linter the project already has. Do not add a second one.
- With ESLint: flat config (`eslint.config.mjs`), `typescript-eslint` recommended type-checked rules, and `no-floating-promises` enabled.
- One formatter (Prettier or Biome). Never hand-format against it.
- Run both before every commit: `references/git-hooks.md`.

## Scripts every project should have

```json
{
  "typecheck": "tsc --noEmit",
  "lint": "eslint .",
  "format": "prettier --write .",
  "format:check": "prettier --check .",
  "test": "vitest run"
}
```

For project-reference setups (such as Vite templates) `typecheck` is `tsc -b`.

## Dependencies

- Use the package manager matching the lockfile. Commit the lockfile.
- Install with the CLI (`npm install x`), never by editing version numbers into `package.json` from memory.
- Before adding a package, check that the platform or an existing dependency does not already do the job.
