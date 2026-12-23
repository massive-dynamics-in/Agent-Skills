# Android and iOS

Edit native files only when a feature needs it, and follow the package's setup instructions for both platforms.

| | Android | iOS |
|---|---|---|
| Identity | `applicationId` in `android/app/build.gradle.kts` | bundle identifier in Xcode |
| Minimum OS | `minSdk` | deployment target |
| Permissions | `android/app/src/main/AndroidManifest.xml` | usage strings in `ios/Runner/Info.plist` |
| Dependencies | Gradle | Swift Package Manager |
| Build host | macOS, Linux, Windows | macOS with Xcode only |

Check current defaults in the generated project (Flutter 3.50 targets Android API 36, with minimum API 24 and iOS 15).

- Android: release builds need `android.permission.INTERNET` in the main manifest; debug builds have it already, so this often fails only in release.
- iOS: Swift Package Manager is the default. CocoaPods is only a fallback for plugins that have not migrated, and is being removed.
- Android: AGP 9 has built-in Kotlin; old plugins that apply the Kotlin plugin themselves may need an update.
- Local servers: the Android emulator reaches your machine at `10.0.2.2`, the iOS simulator at `localhost`. Both block plain HTTP by default; allow it for debug builds only.

## Permissions

```xml
<!-- AndroidManifest.xml -->
<uses-permission android:name="android.permission.CAMERA" />
```

```xml
<!-- Info.plist: without this string iOS kills the app on access -->
<key>NSCameraUsageDescription</key>
<string>Take a photo to attach it to your order.</string>
```

Translate the usage strings (`references/i18n.md`). Ask at the moment of use, handle denial and permanent denial (offer to open settings), and keep the app usable without it where possible. `permission_handler` covers both platforms.

## Native code

Prefer an existing, maintained plugin. Otherwise use Pigeon, which generates type-safe channels from one Dart definition.

```bash
flutter pub add dev:pigeon
dart run pigeon --input pigeons/device_api.dart
```

```dart
// pigeons/device_api.dart
import 'package:pigeon/pigeon.dart';

@ConfigurePigeon(
  PigeonOptions(
    dartOut: 'lib/core/platform/device_api.g.dart',
    kotlinOut:
        'android/app/src/main/kotlin/com/yourcompany/my_app/DeviceApi.g.kt',
    kotlinOptions: KotlinOptions(package: 'com.yourcompany.my_app'),
    swiftOut: 'ios/Runner/DeviceApi.g.swift',
  ),
)
@HostApi()
abstract class DeviceApi {
  String deviceModel();
}
```

```kotlin
// android/app/src/main/kotlin/com/yourcompany/my_app/MainActivity.kt
package com.yourcompany.my_app

import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        DeviceApi.setUp(flutterEngine.dartExecutor.binaryMessenger, object : DeviceApi {
            override fun deviceModel(): String = Build.MODEL
        })
    }
}
```

```swift
// ios/Runner/AppDelegate.swift
import Flutter
import UIKit

class DeviceApiImpl: DeviceApi {
  func deviceModel() throws -> String { UIDevice.current.model }
}

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    DeviceApiSetup.setUp(
      binaryMessenger: engineBridge.applicationRegistrar.messenger(),
      api: DeviceApiImpl()
    )
  }
}
```

Add new Swift files to the Runner target in Xcode, or the build will not find them. Native methods run on the main thread: move slow work off it.
