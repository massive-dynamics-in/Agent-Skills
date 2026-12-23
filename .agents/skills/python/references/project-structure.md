# Python project structure

```bash
uv init --package my-project
cd my-project
uv add pydantic-settings
uv add --dev ruff mypy pytest pytest-asyncio
uv run pytest
```

Then set up the pre-commit hook (`references/git-hooks.md`).

```
.
├── pyproject.toml
├── uv.lock              # commit it
├── .python-version
├── .env.example
├── src/my_project/
│   ├── __init__.py
│   └── ...
└── tests/
    ├── conftest.py
    ├── unit/
    └── integration/
```

Services that are not published as a package (most web apps) may use a flat `app/` folder instead of `src/`. Create them with `uv init --no-package` and change the two settings below, or pytest cannot import `app` and mypy silently skips it:

```toml
[tool.mypy]
files = ["app", "tests"]

[tool.pytest.ini_options]
pythonpath = ["."]
```

## pyproject.toml

```toml
[tool.ruff]
line-length = 100

[tool.ruff.lint]
select = ["E", "F", "I", "UP", "B", "SIM", "ASYNC", "S", "RUF"]

[tool.ruff.lint.per-file-ignores]
"tests/**" = ["S101"]

[tool.mypy]
strict = true
files = ["src", "tests"]

[tool.pytest.ini_options]
testpaths = ["tests"]
asyncio_mode = "auto"
asyncio_default_fixture_loop_scope = "function"
```

Add `plugins = ["pydantic.mypy"]` under `[tool.mypy]` when using Pydantic.

## Dependencies

- `uv add` / `uv remove`, never hand-edited lists.
- `uv sync --locked` in CI and images.
- Keep dev tools in the dev group.
