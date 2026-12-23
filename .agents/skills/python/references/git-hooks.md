# Commit hook (pre-commit + Ruff)

Ruff lints and formats the staged Python files before every commit. New projects get this while scaffolding; in an existing project without a hook, suggest it and add it only when asked.

## Setup

```bash
git init          # if not already a repository
uv add --dev pre-commit
uv run pre-commit install
```

```yaml
# .pre-commit-config.yaml
repos:
  - repo: local
    hooks:
      - id: ruff-check
        name: ruff check
        entry: uv run ruff check --fix --force-exclude
        language: system
        types_or: [python, pyi]
      - id: ruff-format
        name: ruff format
        entry: uv run ruff format --force-exclude
        language: system
        types_or: [python, pyi]
```

The hooks are local so the editor, CI and the commit all use the Ruff version in `uv.lock`.

When a hook changes a file, the commit stops. Stage the change and commit again.

Each clone runs `uv run pre-commit install` once; say so in the project's README.

## Repository that already uses husky

`pre-commit install` refuses to run when husky is set up, for example in a repository that also holds a JavaScript app. Skip pre-commit and run Ruff through lint-staged instead. Put this in `.lintstagedrc.json` in the Python folder:

```json
{ "*.py": ["uv run ruff check --fix --force-exclude", "uv run ruff format --force-exclude"] }
```

## Rules

- Keep mypy and pytest in CI, not in the hook.
- Never skip the hook with `--no-verify`; fix what it reports.
