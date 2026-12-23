# Commit hooks (husky + lint-staged)

Before every commit, lint and Prettier run on the staged files. Fixes are added to the commit; a lint error stops it.

- New project: set this up while scaffolding, before the first commit.
- Existing project: keep the hook tool it has. If it has none, suggest this and add it only when asked.

## Setup

The project needs a git repository (`git init`) and a linter (next section).

```bash
npm install -D husky lint-staged prettier
npx husky init
```

`husky init` writes `.husky/pre-commit` and a `prepare` script, which installs the hook on every `npm install`. Replace the hook's content:

```sh
# .husky/pre-commit
npx lint-staged
```

Make `prepare` tolerate installs without dev dependencies. With plain `husky`, `npm ci --omit=dev` fails:

```bash
npm pkg set scripts.prepare="husky || true"
npm pkg set scripts.format="prettier --write ."
npm pkg set scripts.format:check="prettier --check ."
```

Add to `package.json`:

```json
{
  "lint-staged": {
    "*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}": ["eslint --fix --no-warn-ignored", "prettier --write"],
    "*.{json,css,scss,md,html,yml,yaml}": "prettier --write"
  }
}
```

lint-staged 17 needs Node 22.22.1 or newer.

## Linter

Use the one the project has. Only the first command in `lint-staged` changes:

| Linter | Command |
|---|---|
| ESLint | `eslint --fix --no-warn-ignored` |
| Oxlint | `oxlint --fix` |
| Oxlint with type information | `oxlint --type-aware --fix` |
| Biome (also formats, so no Prettier) | `biome check --write --no-errors-on-unmatched` |

With ESLint, add `eslint-config-prettier` last in the config so the two tools do not fight:

```js
import prettier from "eslint-config-prettier/flat";
// ...existing entries, then:
prettier,
```

## Prettier files

Keep an existing Prettier config. Otherwise the defaults are fine. Prettier already skips what `.gitignore` lists; also exclude:

```
# .prettierignore
package-lock.json
pnpm-lock.yaml
.agents
.claude
```

## Package in a subfolder

When `package.json` is not at the git root (for example `frontend/`), skip `husky init` and run this inside that folder:

```bash
npm pkg set scripts.prepare="cd .. && husky frontend/.husky || true"
mkdir -p .husky
printf 'cd frontend && npx lint-staged\n' > .husky/pre-commit
npm run prepare
```

## Several apps in one repository

Git has one hook path per repository, so set husky up once, in a root `package.json`:

```bash
npm init -y
npm install -D husky lint-staged
npx husky init
echo "npx lint-staged" > .husky/pre-commit
npm pkg set scripts.prepare="husky || true"
```

Give each folder its own config. lint-staged uses the closest one and runs its commands from that folder, so each app uses its own tools:

- JS app: the `lint-staged` key in `frontend/package.json`, with its linter and Prettier installed there.
- Other languages: a config file such as `backend/.lintstagedrc.json`:

```json
{ "*.py": ["uv run ruff check --fix --force-exclude", "uv run ruff format --force-exclude"] }
```

## Rules

- Keep the hook fast: lint and format staged files only. Type check and tests run in CI.
- CI still runs `lint` and `format:check`, because a hook can be skipped.
- Never skip the hook with `--no-verify`; fix what it reports.
