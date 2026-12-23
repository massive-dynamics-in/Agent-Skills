# Testing

| Level | Covers | Command |
|---|---|---|
| Unit | models, repositories, view models | `flutter test` |
| Widget | screen states and interaction | `flutter test` |
| Golden | visual appearance | `flutter test --update-goldens` to accept changes |
| Integration | real app on a device or emulator | `flutter test integration_test` |

## View model

```dart
// test/features/orders/orders_view_model_test.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:my_app/core/network/paged.dart';
import 'package:my_app/features/orders/data/api_orders_repository.dart';
import 'package:my_app/features/orders/data/order.dart';
import 'package:my_app/features/orders/data/orders_repository.dart';
import 'package:my_app/features/orders/presentation/orders_view_model.dart';

class MockOrdersRepository extends Mock implements OrdersRepository {}

void main() {
  test('loads orders from the repository', () async {
    final repository = MockOrdersRepository();
    when(repository.fetchOrders).thenAnswer(
      (_) async => const Paged(
        items: [Order(id: '1', title: 'Desk')],
        page: 1,
        total: 1,
      ),
    );
    final container = ProviderContainer.test(
      overrides: [ordersRepositoryProvider.overrideWithValue(repository)],
    );
    container.listen(ordersViewModelProvider, (_, _) {});

    final orders = await container.read(ordersViewModelProvider.future);

    expect(orders.orders.single.title, 'Desk');
    verify(repository.fetchOrders).called(1);
  });
}
```

## Screen states

```dart
// test/features/orders/orders_screen_test.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:my_app/core/errors/app_exception.dart';
import 'package:my_app/core/network/paged.dart';
import 'package:my_app/features/orders/data/api_orders_repository.dart';
import 'package:my_app/features/orders/data/order.dart';
import 'package:my_app/features/orders/data/orders_repository.dart';
import 'package:my_app/features/orders/presentation/orders_screen.dart';
import 'package:my_app/l10n/app_localizations.dart';

import '../../accessibility.dart';

class FakeOrdersRepository implements OrdersRepository {
  FakeOrdersRepository({this.pages = const [[]], this.error, this.failingPage});

  final List<List<Order>> pages;
  final Exception? error;
  int? failingPage;

  @override
  Future<Paged<Order>> fetchOrders({int page = 1}) async {
    if (error case final error?) throw error;
    if (page == failingPage) throw const AppException(AppErrorKind.offline);
    final total = pages.expand((orders) => orders).length;
    return Paged(items: pages[page - 1], page: page, total: total);
  }
}

Widget app(OrdersRepository repository) => ProviderScope(
  retry: (_, _) => null,
  overrides: [ordersRepositoryProvider.overrideWithValue(repository)],
  child: const MaterialApp(
    localizationsDelegates: [
      AppLocalizations.delegate,
      ...GlobalMaterialLocalizations.delegates,
    ],
    supportedLocales: AppLocalizations.supportedLocales,
    home: OrdersScreen(),
  ),
);

void main() {
  final l10n = lookupAppLocalizations(const Locale('en'));

  const pages = [
    [Order(id: '1', title: 'Desk')],
    [Order(id: '2', title: 'Chair')],
  ];

  testWidgets('loads the next page on request', (tester) async {
    await tester.pumpWidget(app(FakeOrdersRepository(pages: pages)));
    await tester.pumpAndSettle();
    expect(find.text('Desk'), findsOneWidget);
    expect(find.text('Chair'), findsNothing);

    await tester.tap(find.text(l10n.loadMore));
    await tester.pumpAndSettle();

    expect(find.text('Desk'), findsOneWidget);
    expect(find.text('Chair'), findsOneWidget);
    expect(find.text(l10n.loadMore), findsNothing);
  });

  testWidgets('keeps the list when the next page fails', (tester) async {
    final repository = FakeOrdersRepository(pages: pages, failingPage: 2);
    await tester.pumpWidget(app(repository));
    await tester.pumpAndSettle();

    await tester.tap(find.text(l10n.loadMore));
    await tester.pumpAndSettle();
    expect(find.text('Desk'), findsOneWidget);

    repository.failingPage = null;
    await tester.tap(find.text(l10n.tryAgain));
    await tester.pumpAndSettle();
    expect(find.text('Chair'), findsOneWidget);
  });

  testWidgets('shows the empty state', (tester) async {
    await tester.pumpWidget(app(FakeOrdersRepository()));
    await tester.pumpAndSettle();

    expect(find.text(l10n.noOrders), findsOneWidget);
  });

  testWidgets('offers retry on failure', (tester) async {
    const error = AppException(AppErrorKind.offline);
    await tester.pumpWidget(app(FakeOrdersRepository(error: error)));
    await tester.pumpAndSettle();

    expect(find.text(l10n.tryAgain), findsOneWidget);
  });

  testWidgets('meets the accessibility guidelines', (tester) async {
    await tester.pumpWidget(app(FakeOrdersRepository(pages: pages)));
    await tester.pumpAndSettle();

    await expectAccessible(tester);
  });
}
```

## Accessibility

```dart
// test/accessibility.dart
import 'package:flutter_test/flutter_test.dart';

/// Checks tap target sizes, labels and text contrast of what is on screen.
Future<void> expectAccessible(WidgetTester tester) async {
  final semantics = tester.ensureSemantics();
  await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
  await expectLater(tester, meetsGuideline(iOSTapTargetGuideline));
  await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
  await expectLater(tester, meetsGuideline(textContrastGuideline));
  semantics.dispose();
}
```

Call it in each screen's widget test, also with errors or a dialog showing. Still try the screen with TalkBack, VoiceOver and large text: the checks do not cover those.

## Structure

```dart
// test/architecture_test.dart
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

final _import = RegExp(r'''^(?:import|export)\s+['"]([^'"]+)['"]''', multiLine: true);
final _feature = RegExp(r'^lib/features/([^/]+)/');

/// Why `from` must not import `to`, or null when it may.
String? violation(String from, String to) {
  final target = _feature.firstMatch(to)?.group(1);
  if (from.startsWith('lib/core/') && target != null) {
    return 'core must not depend on features';
  }
  if (!to.contains('/presentation/')) return null;
  if (from.contains('/data/')) return 'data must not depend on presentation';
  final source = _feature.firstMatch(from)?.group(1);
  if (source != null && source != target) {
    return 'features must not share presentation';
  }
  return null;
}

void main() {
  test('dependencies point one way', () {
    final offenders = <String>[];
    final files = Directory('lib')
        .listSync(recursive: true)
        .whereType<File>()
        .where((file) => file.path.endsWith('.dart'));

    for (final file in files) {
      final from = file.path.replaceAll(r'\', '/');
      for (final match in _import.allMatches(file.readAsStringSync())) {
        // `my_app` is the package name from pubspec.yaml.
        final uri = match.group(1)!.replaceFirst('package:my_app/', '/lib/');
        if (uri.contains(':')) continue;
        final to = Uri.parse('/$from').resolve(uri).path.substring(1);
        final reason = violation(from, to);
        if (reason != null) offenders.add('$from -> $to: $reason');
      }
    }

    expect(offenders, isEmpty);
  });
}
```

## Integration

```dart
// integration_test/app_test.dart
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:my_app/app/app.dart';
import 'package:my_app/l10n/app_localizations.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('app starts on the orders screen', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: App()));
    await tester.pump();

    final l10n = lookupAppLocalizations(const Locale('en'));
    expect(find.text(l10n.orders), findsOneWidget);
  });
}
```

Needs a running device or emulator; run it on both platforms. For permission dialogs and other native UI, use `patrol`.

## Rules

- Take expected text from `AppLocalizations`, not literals.
- Prefer fakes; mock only what you must verify.
- Find by text, semantics or `Key`, not widget position.
- `pumpAndSettle` never returns with an endless animation; use `pump(duration)` there.
- No real network or time in unit and widget tests.
- Plugins have no native side in `flutter test`: wrap them in your own class and fake it.
