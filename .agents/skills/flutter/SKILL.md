---
name: flutter
description: Flutter and Dart mobile app development for Android and iOS - project structure, Dart style, widgets, Riverpod state, navigation, networking, sign-in, storage, localization, native platform code, permissions, signing, store release and testing. Use when creating or changing a Flutter app, screen or widget, editing pubspec.yaml or the android and ios folders, or debugging Flutter builds.
---

# Flutter (Android and iOS)

If `conventions.md` exists in this folder, read it first. Its rules override this skill. (Delete the file to use community defaults.)

## Check the version first

Run `flutter --version` and read `pubspec.yaml`. Since Flutter 3.50, Material and Cupertino live in the `material_ui` and `cupertino_ui` packages, and `package:flutter/material.dart` and `cupertino.dart` are deprecated. Most older examples still use the old imports.

- New code on 3.50+: `import 'package:material_ui/material_ui.dart';`
- Existing project being upgraded (only when asked): `dart fix --apply --code=migrate_design_widgets`
- Project below 3.50: keep its imports.

## Defaults

Riverpod for state and dependency injection, `go_router` for navigation, `dio` for HTTP, `flutter_secure_storage` for secrets, `flutter_lints` for analysis. Use what the existing project uses first.

## Rules

- **No hardcoded user-facing text, ever.** Every string comes from ARB files, set up before the first screen.
- New projects format and analyze on every commit (`references/git-hooks.md`).
- Create projects, add packages and generate code with the CLI (`flutter create`, `flutter pub add`), never by typing dependencies into `pubspec.yaml`.
- Widgets show state; view models hold logic; repositories fetch data. No HTTP calls in widgets.
- Every async screen has loading, empty and error states.
- Secrets are never in the app bundle. Tokens go in secure storage, not preferences.
- Test on both platforms; behaviour differs. Say which platforms you actually ran.
- Layouts adapt to phones and tablets, in portrait and landscape.
- Request a permission only when the feature needs it.

## Structure

Feature first: `lib/features/<domain>/data/` and `presentation/`, with `lib/app/` and `lib/core/`. Screens use view models, view models use repositories, never the reverse.

Read `references/project-structure.md` before creating a file, and keep the project's existing layout.

## References

| Task | Read |
|---|---|
| New project, folder layout, a feature end to end | `references/project-structure.md` |
| Dart and widget coding style | `references/coding-style.md` |
| Translations (any task that shows text) | `references/i18n.md` |
| State, navigation, storage, performance, accessibility, security | `references/best-practices.md` |
| Sign-in, token renewal, protected screens | `references/auth.md` |
| Android and iOS setup, permissions, native code | `references/platforms.md` |
| Unit, widget, golden, accessibility and integration tests | `references/testing.md` |
| Signing, builds, stores, CI | `references/release.md` |
| Pre-commit hook | `references/git-hooks.md` |

## Done means

`dart format .`, `flutter analyze` and `flutter test` pass, and no string is hardcoded in the UI. Native changes were also built for each affected platform (iOS needs macOS with Xcode, Android needs the Android SDK); if you could not build one, say so.
