# Release

Publishing, uploading to a store and changing signing keys need the user's explicit approval.

## Version

`version: 1.2.0+12` in `pubspec.yaml`: the name users see, then the build number, which must increase with every upload.

## Android signing

```bash
keytool -genkey -v -keystore ~/upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```

`android/key.properties` (ignored by git) holds `storeFile`, `storePassword`, `keyAlias` and `keyPassword`. In `android/app/build.gradle.kts`:

```kotlin
val keyProperties = java.util.Properties().apply {
    val file = rootProject.file("key.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

android {
    signingConfigs {
        create("release") {
            keyAlias = keyProperties.getProperty("keyAlias")
            keyPassword = keyProperties.getProperty("keyPassword")
            storeFile = keyProperties.getProperty("storeFile")?.let { file(it) }
            storePassword = keyProperties.getProperty("storePassword")
        }
    }
    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
        }
    }
}
```

Replace the generated debug signing line. Back up the keystore; never commit it.

## iOS signing

Needs an Apple Developer account. Set the team and bundle identifier in Xcode (`ios/Runner.xcworkspace`); keep certificates and API keys out of the repo.

## Build

```bash
flutter build appbundle --release --dart-define-from-file=env/prod.json
flutter build ipa --release --dart-define-from-file=env/prod.json
```

Add `--obfuscate --split-debug-info=build/symbols` and keep the symbols. Test the release build on real devices: it behaves differently from debug.

Separate dev, staging and production with flavors (`--flavor`), each with its own application id.

## Store checklist

Requirements change every year; check the current Google Play and App Store pages. As of December 2026:

- Google Play: target API level 36.
- App Store: built with Xcode 26 and the iOS 26 SDK or later.
- Privacy: App Store privacy details and `PrivacyInfo.xcprivacy`, Play Data safety form, privacy policy URL.
- Apps with accounts must let users delete them.
- Icons, splash screen, screenshots, review test account.
- Roll out in stages (internal testing and TestFlight first).

## CI

```yaml
# .github/workflows/mobile.yml
name: Mobile
on: [pull_request]

permissions:
  contents: read

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: subosito/flutter-action@v2
        with:
          channel: stable
          cache: true
      - run: flutter pub get
      - run: dart format --output=none --set-exit-if-changed .
      - run: flutter analyze
      - run: flutter test
```

Android builds need a `setup-java` step with JDK 17 or newer; iOS builds need a `macos` runner. Pin `flutter-version` to match the project.
