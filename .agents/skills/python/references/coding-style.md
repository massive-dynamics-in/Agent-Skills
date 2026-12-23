# Python coding style

## Naming

`snake_case` for modules, functions and variables; `PascalCase` for classes; `UPPER_SNAKE_CASE` for constants; a leading underscore for internal names.

## Typing

- Modern syntax: `list[str]`, `str | None`, `type UserId = str`, generics as `def first[T](items: Sequence[T]) -> T` (3.12+).
- Accept abstract types (`Sequence`, `Mapping`, `Iterable`); return concrete ones.
- Avoid `Any`; use `object` or a `Protocol`.
- Data shapes: Pydantic at boundaries, `@dataclass(frozen=True, slots=True)` internally.
- Closed sets: `Literal` or `StrEnum`.

## Functions and modules

- Small and single-purpose; return early.
- Keyword-only arguments for flags: `def export(rows, *, include_header: bool = True)`.
- No work at import time.
- Comprehensions for simple transforms, loops when there is branching.
- `pathlib.Path` over string paths; `with` for every resource.
- Timezone-aware datetimes: `datetime.now(UTC)`.
- `Decimal` or integer minor units for money.

## Errors

```python
class AppError(Exception):
    """Base class for expected, handled failures."""


class NotFoundError(AppError):
    pass
```

- Catch specific exceptions; re-raise with `raise NewError("...") from err`.
- Handle errors where you can act on them; log once at the boundary with `logger.exception`.

## Logging

```python
import logging

logger = logging.getLogger(__name__)
logger.info("order created", extra={"order_id": order_id})
```

Configure logging once in the entry point. Never log secrets or personal data.

## Async

- `asyncio.TaskGroup` for concurrent work; `asyncio.timeout()` around anything that can hang.
- No `time.sleep`, blocking HTTP clients or blocking drivers in `async def`; use `asyncio.to_thread` if unavoidable.
- Keep references to background tasks, and prefer a real queue for durable work.
- Bound concurrency with `asyncio.Semaphore`.

## Docstrings

For public modules, classes and functions whose behaviour is not obvious. Say what and why, not line by line.
