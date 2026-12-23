# pytest

```python
from decimal import Decimal

import pytest


def apply_discount(price: Decimal, percent: int) -> Decimal:
    if not 0 <= percent <= 100:
        raise ValueError("percent must be between 0 and 100")
    return price * (100 - percent) / 100


@pytest.mark.parametrize(("percent", "expected"), [(0, "100"), (25, "75"), (100, "0")])
def test_apply_discount(percent: int, expected: str) -> None:
    assert apply_discount(Decimal("100"), percent) == Decimal(expected)


def test_rejects_invalid_percent() -> None:
    with pytest.raises(ValueError, match="between 0 and 100"):
        apply_discount(Decimal("100"), 101)
```

## Fixtures

```python
# tests/conftest.py
from collections.abc import Iterator
from pathlib import Path

import pytest


@pytest.fixture
def data_file(tmp_path: Path) -> Iterator[Path]:
    path = tmp_path / "data.csv"
    path.write_text("id,name\n1,Ada\n")
    yield path
```

## Rules

- Names describe behaviour; one behaviour per test.
- Built-in fixtures: `tmp_path`, `monkeypatch`, `caplog`.
- Mock at boundaries only (network, time, third-party SDKs). Patch where a name is used, not where it is defined, and use `autospec=True`.
- Prefer passing fakes over patching.
- No real network calls, no `sleep`, no order dependence.
- Async tests need `pytest-asyncio` with `asyncio_mode = "auto"`.
- A bug fix starts with a failing test.

```bash
uv run pytest -x -q                    # stop at first failure
uv run pytest -k discount              # by name
uv run pytest --cov=my_project         # needs pytest-cov
```
