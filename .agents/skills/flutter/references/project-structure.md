# Project structure

## New project

```bash
flutter create --org com.yourcompany --platforms android,ios my_app
cd my_app
flutter pub add flutter_riverpod go_router dio flutter_secure_storage
flutter pub add dev:mocktail 'dev:integration_test:{"sdk":"flutter"}'
flutter pub add 'flutter_localizations:{"sdk":"flutter"}' intl:any
flutter run
```

Then set up translations (`references/i18n.md`) before the first screen, and the commit hook (`references/git-hooks.md`).

The organization id becomes the application id and bundle id. It is very hard to change after release, so ask for it.

## Layout

Feature first, with layers inside each feature:

```
lib/
├── main.dart
├── app/                    # app widget, router, theme
├── core/                   # config, network, storage, errors, shared widgets
├── features/
│   └── orders/
│       ├── data/           # models, repository (API and cache)
│       └── presentation/   # screens, view model, widgets
└── l10n/
test/                       # mirrors lib/
integration_test/
assets/
android/   ios/
```

Add a `domain/` folder only when business rules are shared between view models.

Dependencies point one way: `presentation/` uses `data/`, never the reverse. `core/` does not import from `features/`, and a feature does not import another feature's `presentation/`. `references/testing.md` has a test that enforces this.

Flutter's own architecture guide groups data code by type instead (`data/repositories/`, `data/services/`). Prefer that when many features share the same repositories.

## A feature end to end

The package name below is `my_app`. Lists are paginated: the repository returns one page and its total, and the screen loads more on request.

```dart
// lib/core/config.dart
/// Set with --dart-define-from-file=env/dev.json. These values are public.
const apiBaseUrl = String.fromEnvironment(
  'API_BASE_URL',
  defaultValue: 'https://api.example.com/api/v1',
);
```

```dart
// lib/core/errors/app_exception.dart
import 'package:dio/dio.dart';

enum AppErrorKind { offline, unauthorized, notFound, server }

class AppException implements Exception {
  const AppException(this.kind);

  factory AppException.fromDio(DioException error) {
    final kind = switch (error.response?.statusCode) {
      401 => AppErrorKind.unauthorized,
      404 => AppErrorKind.notFound,
      null => AppErrorKind.offline,
      _ => AppErrorKind.server,
    };
    return AppException(kind);
  }

  final AppErrorKind kind;

  @override
  String toString() => 'AppException(${kind.name})';
}
```

```dart
// lib/core/storage/token_store.dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class TokenStore {
  const TokenStore([this._storage = const FlutterSecureStorage()]);

  static const _key = 'access_token';
  final FlutterSecureStorage _storage;

  Future<String?> read() => _storage.read(key: _key);
  Future<void> write(String token) => _storage.write(key: _key, value: token);
  Future<void> clear() => _storage.delete(key: _key);
}
```

```dart
// lib/core/network/api_client.dart
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../config.dart';
import '../storage/token_store.dart';

final tokenStoreProvider = Provider<TokenStore>((ref) => const TokenStore());

final dioProvider = Provider<Dio>((ref) {
  final tokens = ref.watch(tokenStoreProvider);
  final dio = Dio(
    BaseOptions(
      baseUrl: apiBaseUrl,
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 20),
    ),
  );
  dio.interceptors.add(
    InterceptorsWrapper(
      onRequest: (options, handler) async {
        final token = await tokens.read();
        if (token != null) options.headers['Authorization'] = 'Bearer $token';
        handler.next(options);
      },
    ),
  );
  ref.onDispose(dio.close);
  return dio;
});
```

```dart
// lib/features/orders/data/order.dart
class Order {
  const Order({required this.id, required this.title});

  factory Order.fromJson(Map<String, dynamic> json) => switch (json) {
    {'id': final String id, 'title': final String title} => Order(
      id: id,
      title: title,
    ),
    _ => throw const FormatException('Invalid order'),
  };

  final String id;
  final String title;
}
```

```dart
// lib/core/network/paged.dart

/// One page of a list, with the total number of records from `meta`.
class Paged<T> {
  const Paged({required this.items, required this.page, required this.total});

  final List<T> items;
  final int page;
  final int total;
}
```

```dart
// lib/features/orders/data/orders_repository.dart
import '../../../core/network/paged.dart';
import 'order.dart';

abstract interface class OrdersRepository {
  Future<Paged<Order>> fetchOrders({int page = 1});
}
```

```dart
// lib/features/orders/data/api_orders_repository.dart
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/app_exception.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/paged.dart';
import 'order.dart';
import 'orders_repository.dart';

class ApiOrdersRepository implements OrdersRepository {
  const ApiOrdersRepository(this._dio);

  final Dio _dio;

  @override
  Future<Paged<Order>> fetchOrders({int page = 1}) async {
    try {
      // Success bodies are `{success, data, meta}`. Dio throws on error statuses.
      final response = await _dio.get<Map<String, dynamic>>(
        '/orders',
        queryParameters: {'page': page},
      );
      return switch (response.data) {
        {'data': final List<dynamic> data, 'meta': {'total': final int total}} =>
          Paged(
            items: [
              for (final item in data)
                Order.fromJson(item as Map<String, dynamic>),
            ],
            page: page,
            total: total,
          ),
        _ => throw const FormatException('Invalid order list'),
      };
    } on DioException catch (error) {
      throw AppException.fromDio(error);
    }
  }
}

final ordersRepositoryProvider = Provider<OrdersRepository>(
  (ref) => ApiOrdersRepository(ref.watch(dioProvider)),
);
```

```dart
// lib/features/orders/presentation/orders_state.dart
import '../data/order.dart';

/// Every page loaded so far.
class OrdersState {
  const OrdersState({
    required this.orders,
    required this.page,
    required this.total,
    this.isLoadingMore = false,
    this.loadMoreFailed = false,
  });

  final List<Order> orders;
  final int page;
  final int total;
  final bool isLoadingMore;
  final bool loadMoreFailed;

  bool get hasMore => orders.length < total;

  OrdersState copyWith({bool isLoadingMore = false, bool loadMoreFailed = false}) =>
      OrdersState(
        orders: orders,
        page: page,
        total: total,
        isLoadingMore: isLoadingMore,
        loadMoreFailed: loadMoreFailed,
      );
}
```

```dart
// lib/features/orders/presentation/orders_view_model.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/app_exception.dart';
import '../data/api_orders_repository.dart';
import 'orders_state.dart';

class OrdersViewModel extends AsyncNotifier<OrdersState> {
  @override
  Future<OrdersState> build() async {
    final first = await ref.watch(ordersRepositoryProvider).fetchOrders();
    return OrdersState(orders: first.items, page: first.page, total: first.total);
  }

  Future<void> refresh() async {
    ref.invalidateSelf();
    await future;
  }

  /// Adds the next page. A failure keeps what is already on screen.
  Future<void> loadMore() async {
    final current = state.value;
    if (current == null || current.isLoadingMore || !current.hasMore) return;
    final loading = current.copyWith(isLoadingMore: true);
    state = AsyncData(loading);

    try {
      final next = await ref
          .read(ordersRepositoryProvider)
          .fetchOrders(page: current.page + 1);
      // The screen was closed or the list reloaded in the meantime.
      if (!ref.mounted || !identical(state.value, loading)) return;
      final orders = [...current.orders, ...next.items];
      state = AsyncData(
        OrdersState(
          orders: orders,
          page: next.page,
          // An empty page means there is nothing more, whatever was counted before.
          total: next.items.isEmpty ? orders.length : next.total,
        ),
      );
    } on AppException {
      if (!ref.mounted || !identical(state.value, loading)) return;
      state = AsyncData(current.copyWith(loadMoreFailed: true));
    }
  }
}

final ordersViewModelProvider =
    AsyncNotifierProvider.autoDispose<OrdersViewModel, OrdersState>(
      OrdersViewModel.new,
    );
```

```dart
// lib/features/orders/presentation/orders_screen.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../l10n/app_localizations.dart';
import 'orders_state.dart';
import 'orders_view_model.dart';

class OrdersScreen extends ConsumerWidget {
  const OrdersScreen({super.key, this.actions});

  /// Buttons for the app bar, such as sign out.
  final List<Widget>? actions;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final orders = ref.watch(ordersViewModelProvider);
    final l10n = AppLocalizations.of(context);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.orders), actions: actions),
      body: SafeArea(
        child: switch (orders) {
          AsyncValue(:final value?) when value.orders.isEmpty => Center(
            child: Text(l10n.noOrders),
          ),
          AsyncValue(:final value?) => RefreshIndicator.adaptive(
            onRefresh: () =>
                ref.read(ordersViewModelProvider.notifier).refresh(),
            child: ListView.builder(
              itemCount: value.orders.length + (value.hasMore ? 1 : 0),
              itemBuilder: (context, index) {
                if (index == value.orders.length) {
                  return _LoadMore(value);
                }
                final order = value.orders[index];
                return ListTile(
                  key: ValueKey(order.id),
                  title: Text(order.title),
                );
              },
            ),
          ),
          AsyncValue(error: != null) => Center(
            child: FilledButton(
              onPressed: () => ref.invalidate(ordersViewModelProvider),
              child: Text(l10n.tryAgain),
            ),
          ),
          _ => const Center(child: CircularProgressIndicator.adaptive()),
        },
      ),
    );
  }
}

/// The last row while there are more pages.
class _LoadMore extends ConsumerWidget {
  const _LoadMore(this.state);

  final OrdersState state;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (state.isLoadingMore) {
      return const Center(child: CircularProgressIndicator.adaptive());
    }
    final l10n = AppLocalizations.of(context);
    return TextButton(
      onPressed: () => ref.read(ordersViewModelProvider.notifier).loadMore(),
      child: Text(state.loadMoreFailed ? l10n.tryAgain : l10n.loadMore),
    );
  }
}
```

```dart
// lib/app/router.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../features/orders/presentation/orders_screen.dart';
import '../l10n/app_localizations.dart';

final routerProvider = Provider<GoRouter>((ref) {
  final router = GoRouter(
    routes: [GoRoute(path: '/', builder: (_, _) => const OrdersScreen())],
    errorBuilder: (context, _) => Scaffold(
      body: Center(child: Text(AppLocalizations.of(context).pageNotFound)),
    ),
  );
  ref.onDispose(router.dispose);
  return router;
});
```

```dart
// lib/app/app.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../l10n/app_localizations.dart';
import 'router.dart';

class App extends ConsumerWidget {
  const App({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return MaterialApp.router(
      onGenerateTitle: (context) => AppLocalizations.of(context).appName,
      localizationsDelegates: const [
        AppLocalizations.delegate,
        ...GlobalMaterialLocalizations.delegates,
      ],
      supportedLocales: AppLocalizations.supportedLocales,
      theme: ThemeData(colorScheme: .fromSeed(seedColor: Colors.indigo)),
      darkTheme: ThemeData(
        colorScheme: .fromSeed(seedColor: Colors.indigo, brightness: .dark),
      ),
      routerConfig: ref.watch(routerProvider),
    );
  }
}
```

```dart
// lib/main.dart
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'app/app.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  PlatformDispatcher.instance.onError = (error, stack) {
    debugPrint('Unhandled: $error\n$stack'); // send to crash reporting
    return true;
  };
  runApp(const ProviderScope(child: App()));
}
```
