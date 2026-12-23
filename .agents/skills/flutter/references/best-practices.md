# Best practices

## State (Riverpod 3)

| State | Home |
|---|---|
| one widget (controller, toggle) | `StatefulWidget` |
| screen data from a repository | `AsyncNotifier` |
| screen or app state with logic | `Notifier` |
| dependencies (client, repository) | `Provider` |

- `ref.watch` in `build`, `ref.read` in callbacks, `ref.listen` for one-off effects such as snack bars.
- Use `autoDispose` for screen data.
- State is immutable: assign a new value, do not mutate the old one.
- After an `await` inside a notifier, check `ref.mounted`.
- Failed providers retry automatically. Turn that off for errors that will not fix themselves, and in tests.
- If the project uses Bloc, follow Bloc.

## Navigation

Declare routes in one place with `go_router`. Pass ids in the path, not objects, so deep links work. Guard with `redirect`; the server still enforces access.

## Networking and offline

One configured client, timeouts on everything, map transport errors to app errors in the repository. Retry only idempotent requests. Phones lose connectivity often: show cached data where useful and make submit buttons safe against double taps.

## Storage

| Data | Use |
|---|---|
| tokens, secrets | `flutter_secure_storage` (Keychain, Keystore) |
| small preferences | `shared_preferences` |
| structured or offline data | `drift` (SQLite) |
| files | `path_provider` |

## Performance

- Measure in profile mode (`flutter run --profile`) on a real, mid-range device; debug mode is misleading.
- `ListView.builder` / slivers for long lists.
- `const` widgets; keep rebuilds narrow with `select`.
- Size images to their display size (`cacheWidth`); cache network images.
- Move heavy parsing or computation to `Isolate.run`.
- Check size with `flutter build appbundle --analyze-size --target-platform android-arm64`.

## Adaptive UI and accessibility

- `SafeArea`, keyboard insets, and both orientations or a locked one by decision.
- Layouts from constraints (`LayoutBuilder`), not device checks; phones, tablets and foldables differ.
- Platform conventions: `.adaptive` constructors, system back and predictive back on Android, swipe back on iOS.
- Tap targets at least 48x48; `Semantics` or `tooltip` for icon buttons.
- Test with large text scale, a screen reader (TalkBack, VoiceOver) and dark mode.

## Security

- Anything in the app can be extracted: no secret API keys, private endpoints or trust in client checks.
- HTTPS only.
- Validate deep link input.
- Never log tokens or personal data.
- Review a package's maintenance and permissions before adding it.

## Crashes and logging

Set `FlutterError.onError` and `PlatformDispatcher.instance.onError` to your crash reporter, and upload symbol files for obfuscated builds.
