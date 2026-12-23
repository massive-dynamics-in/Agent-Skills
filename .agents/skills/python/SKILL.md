---
name: python
description: Python coding standards - project structure, uv, typing, style with Ruff and mypy, error handling, logging, async and pytest. Use when writing, reviewing or testing any Python code, setting up a Python project or pyproject.toml, or managing Python dependencies.
---

# Python

The language baseline for Python code. Framework skills, when present, build on it.

## Stack defaults

uv for environments and dependencies, `pyproject.toml` for all config, Ruff for lint and format, mypy (or Pyright) in strict mode, pytest.

Use what the existing project uses (pip, Poetry, and so on) before these defaults.

## Python version

Use the newest version all key dependencies support, and pin it in `.python-version` and `requires-python`. Check this: some libraries lag behind the latest release.

## Rules

- Type hints on all function signatures.
- No mutable default arguments, no bare `except`, no `import *`.
- Configuration through validated settings, not scattered `os.environ`.
- `logging` (or structlog), not `print`, in applications.
- Never block the event loop in async code.
- Never `eval`, `exec` or unpickle untrusted data.
- New projects lint and format staged files with a pre-commit hook (`references/git-hooks.md`).
- Add packages by command (`uv add x`; in a pip project `pip install x` or `pip3 install x`, then `pip freeze > requirements.txt`), never by typing them into `pyproject.toml` or `requirements.txt`.

## Structure

Packages use `src/<package>/`; applications that are not published may use a flat `app/`. Tests go in `tests/`. Read `references/project-structure.md` before creating a file. A framework skill's layout wins.

## References

| Task | Read |
|---|---|
| Layout, pyproject, uv | `references/project-structure.md` |
| Style, typing, errors, async | `references/coding-style.md` |
| pytest | `references/testing.md` |
| Pre-commit hook | `references/git-hooks.md` |

## Done means

`uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy` and `uv run pytest` pass.
