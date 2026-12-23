# CI/CD

Action versions below were current in December 2026; check for newer releases. For stronger supply-chain safety, pin actions to a commit SHA.

## Node.js

Expects `.nvmrc` and the scripts `lint`, `format:check`, `typecheck`, `test` and `build`. Each framework skill's setup creates them.

```yaml
# .github/workflows/ci.yml
name: CI
on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run format:check
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
```

## Python

```yaml
jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
      - uses: astral-sh/setup-uv@v10.4.2
        with:
          enable-cache: true
      - run: uv sync --locked
      - run: uv run ruff check .
      - run: uv run ruff format --check .
      - run: uv run mypy
      - run: uv run pytest
```

## Delivery

1. Merge to main builds an image tagged with the commit SHA.
2. Deploy to staging, run smoke tests.
3. Promote the same image to production, with approval (GitHub environments).
4. Run backward-compatible migrations before the new version takes traffic.
5. Roll back by redeploying the previous tag.

Use OIDC for cloud credentials instead of long-lived keys. Do not use `pull_request_target` to run untrusted code.

## Observability

- `/health` (process alive) and `/ready` (dependencies reachable).
- Structured logs with request ids; metrics for rate, errors and latency; error tracking; traces with OpenTelemetry.
- Alert on user-visible symptoms, with a runbook for each alert.
