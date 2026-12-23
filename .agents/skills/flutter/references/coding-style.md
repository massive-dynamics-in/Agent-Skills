# Dart and widget style

## Naming

| Thing | Convention |
|---|---|
| Files and folders | `snake_case.dart` |
| Classes, enums, extensions, typedefs | `PascalCase` |
| Members, variables, constants | `camelCase` |
| Private to the library | `_leadingUnderscore` |

One public class per file, named after the file. A small enum used only by that class may share its file.

## Language

- Sound null safety: avoid `!` and `late` unless the invariant is obvious.
- `final` by default, `const` wherever possible.
- Use records, patterns, `switch` expressions and `sealed` classes for closed sets:
  ```dart
  sealed class LoginState {}

  class LoggedOut extends LoginState {}

  class LoggedIn extends LoginState {
    LoggedIn(this.userId);
    final String userId;
  }
  ```
- Dot shorthands (`.center`, `.fromSeed`) where the type is obvious, if the project's Dart version allows them (3.10+).
- Trailing commas, then let `dart format` decide layout.
- `async`/`await`; never leave a future unawaited (use `unawaited(...)` deliberately).
- Do not use `dynamic`; parse JSON at the boundary into typed models.
- Catch specific types with `on`; do not swallow errors.

## Widgets

- Small widgets in their own classes, not `_buildX()` methods: separate classes rebuild independently and can be `const`.
- `StatelessWidget` or `ConsumerWidget` by default; `StatefulWidget` only for local UI state (controllers, animation, focus).
- Dispose every controller, focus node, stream subscription and timer.
- No work in `build`: no requests, no heavy computation, no side effects.
- After an `await`, check `context.mounted` before using `context`.
- Use `Theme.of(context)` colors and text styles, not literal values.
- Give list items stable keys.

```dart
onPressed: () async {
  await repository.save(order);
  if (!context.mounted) return;
  Navigator.of(context).pop();
}
```

## Analysis

Keep `include: package:flutter_lints/flutter.yaml` in `analysis_options.yaml` and add:

```yaml
analyzer:
  language:
    strict-casts: true
    strict-raw-types: true
linter:
  rules:
    - unawaited_futures
    - avoid_dynamic_calls
```

## Models and code generation

Hand-written `fromJson` is fine for a few models. For many, use `json_serializable` or `freezed` and run `dart run build_runner build`. Never edit generated files.
