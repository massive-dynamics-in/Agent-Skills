# Signing in

For an app that calls an API with sign-in, such as the auth references of the backend skills. If the project uses a hosted identity provider, use its SDK instead.

- Both tokens live in secure storage (Keychain, Keystore), never in preferences.
- A 401 renews the session once and repeats the request. Requests that expire together share one renewal, because a refresh token works only once.
- Only a refused renewal signs the user out. Being offline does not.
- The app starts signed in when tokens are stored, without waiting for the network.
- On iOS the Keychain outlives an uninstall, so a reinstalled app may start signed in.

The examples read `accessToken` and `refreshToken`. A FastAPI backend calls them `access_token` and `refresh_token`, in both directions.

## Tokens and session

These replace `token_store.dart` of `references/project-structure.md`, and add what the router follows.

```dart
// lib/core/storage/token_store.dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class Tokens {
  const Tokens({required this.access, required this.refresh});

  factory Tokens.fromJson(Map<String, dynamic> json) => Tokens(
    access: json['accessToken'] as String,
    refresh: json['refreshToken'] as String,
  );

  final String access;
  final String refresh;
}

class TokenStore {
  const TokenStore([this._storage = const FlutterSecureStorage()]);

  static const _access = 'access_token';
  static const _refresh = 'refresh_token';
  final FlutterSecureStorage _storage;

  Future<Tokens?> read() async {
    final access = await _storage.read(key: _access);
    final refresh = await _storage.read(key: _refresh);
    if (access == null || refresh == null) return null;
    return Tokens(access: access, refresh: refresh);
  }

  Future<void> write(Tokens tokens) async {
    await _storage.write(key: _access, value: tokens.access);
    await _storage.write(key: _refresh, value: tokens.refresh);
  }

  Future<void> clear() async {
    await _storage.delete(key: _access);
    await _storage.delete(key: _refresh);
  }
}
```

```dart
// lib/core/session/session.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Overridden in `main` from the stored tokens.
final initialSessionProvider = Provider<bool>((ref) => false);

/// Whether someone is signed in. The router follows it.
final sessionProvider = NotifierProvider<Session, bool>(Session.new);

class Session extends Notifier<bool> {
  @override
  bool build() => ref.watch(initialSessionProvider);

  void signedIn() => state = true;
  void signedOut() => state = false;
}
```

## HTTP client

```dart
// lib/core/network/auth_interceptor.dart
import 'package:dio/dio.dart';

import '../storage/token_store.dart';

/// Adds the access token, and renews it once when the API answers 401.
class AuthInterceptor extends Interceptor {
  AuthInterceptor({
    required this.tokens,
    required this.api,
    required this.onSignedOut,
  });

  final TokenStore tokens;

  /// A client without this interceptor, for renewing and repeating.
  final Dio api;
  final void Function() onSignedOut;
  Future<String?>? _renewal;

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final stored = await tokens.read();
    if (stored != null) {
      options.headers['Authorization'] = 'Bearer ${stored.access}';
    }
    handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final request = err.requestOptions;
    final sent = request.headers['Authorization'];
    // A 401 from the auth routes means wrong credentials or no session.
    if (err.response?.statusCode != 401 ||
        request.path.startsWith('/auth/') ||
        sent == null) {
      return handler.next(err);
    }
    try {
      final stored = await tokens.read();
      // Another request may have renewed while this one was in flight.
      final access = stored != null && sent != 'Bearer ${stored.access}'
          ? stored.access
          : await (_renewal ??= _renew().whenComplete(() => _renewal = null));
      if (access == null) return handler.next(err);

      request.headers['Authorization'] = 'Bearer $access';
      // A form can be sent only once.
      if (request.data case final FormData form) request.data = form.clone();
      handler.resolve(await api.fetch<dynamic>(request));
    } on DioException catch (error) {
      handler.next(error);
    } catch (_) {
      handler.next(err);
    }
  }

  /// The new access token, or null when the session is over.
  Future<String?> _renew() async {
    final stored = await tokens.read();
    if (stored == null) return null;
    try {
      final response = await api.post<Map<String, dynamic>>(
        '/auth/refresh',
        data: {'refreshToken': stored.refresh},
      );
      final renewed = Tokens.fromJson(
        response.data!['data'] as Map<String, dynamic>,
      );
      // The user may have signed out while this was in flight.
      if (await tokens.read() == null) return null;
      await tokens.write(renewed);
      return renewed.access;
    } on DioException catch (error) {
      if (error.response?.statusCode != 401) rethrow;
      await tokens.clear();
      onSignedOut();
      return null;
    }
  }
}
```

```dart
// lib/core/network/api_client.dart
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../config.dart';
import '../session/session.dart';
import '../storage/token_store.dart';
import 'auth_interceptor.dart';

final tokenStoreProvider = Provider<TokenStore>((ref) => const TokenStore());

BaseOptions _options() => BaseOptions(
  baseUrl: apiBaseUrl,
  connectTimeout: const Duration(seconds: 10),
  receiveTimeout: const Duration(seconds: 20),
);

final dioProvider = Provider<Dio>((ref) {
  final plain = Dio(_options());
  final dio = Dio(_options());
  dio.interceptors.add(
    AuthInterceptor(
      tokens: ref.watch(tokenStoreProvider),
      api: plain,
      onSignedOut: () => ref.read(sessionProvider.notifier).signedOut(),
    ),
  );
  ref.onDispose(() {
    dio.close();
    plain.close();
  });
  return dio;
});
```

## Sign in and out

```dart
// lib/features/auth/data/auth_repository.dart
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/app_exception.dart';
import '../../../core/network/api_client.dart';
import '../../../core/session/session.dart';
import '../../../core/storage/token_store.dart';

class AuthRepository {
  const AuthRepository(this._dio, this._tokens, this._session);

  final Dio _dio;
  final TokenStore _tokens;
  final Session _session;

  Future<void> signIn(String email, String password) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        '/auth/login',
        data: {'email': email, 'password': password},
      );
      await _tokens.write(
        Tokens.fromJson(response.data!['data'] as Map<String, dynamic>),
      );
      _session.signedIn();
    } on DioException catch (error) {
      throw AppException.fromDio(error);
    }
  }

  Future<void> signOut() async {
    final stored = await _tokens.read();
    await _tokens.clear();
    _session.signedOut();
    if (stored == null) return;
    try {
      await _dio.post<void>(
        '/auth/logout',
        data: {'refreshToken': stored.refresh},
      );
    } on DioException {
      // This device is signed out even if the API cannot be reached.
    }
  }
}

final authRepositoryProvider = Provider<AuthRepository>(
  (ref) => AuthRepository(
    ref.watch(dioProvider),
    ref.watch(tokenStoreProvider),
    ref.watch(sessionProvider.notifier),
  ),
);
```

```dart
// lib/features/auth/presentation/auth_view_model.dart
import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/auth_repository.dart';

class AuthViewModel extends AsyncNotifier<void> {
  @override
  FutureOr<void> build() {}

  Future<void> signIn(String email, String password) async {
    if (state.isLoading) return;
    state = const AsyncLoading();
    final result = await AsyncValue.guard(
      () => ref.read(authRepositoryProvider).signIn(email, password),
    );
    // Signing in leaves the screen, which disposes this.
    if (ref.mounted) state = result;
  }

  Future<void> signOut() => ref.read(authRepositoryProvider).signOut();
}

final authViewModelProvider =
    AsyncNotifierProvider.autoDispose<AuthViewModel, void>(AuthViewModel.new);
```

```dart
// lib/features/auth/presentation/login_screen.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/errors/app_exception.dart';
import '../../../l10n/app_localizations.dart';
import 'auth_view_model.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _submit() {
    if (!_form.currentState!.validate()) return;
    ref
        .read(authViewModelProvider.notifier)
        .signIn(_email.text.trim(), _password.text);
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(authViewModelProvider);
    final l10n = AppLocalizations.of(context);
    final error = switch (state) {
      AsyncValue(isLoading: true) => null,
      AsyncError(error: AppException(kind: AppErrorKind.unauthorized)) =>
        l10n.wrongCredentials,
      AsyncError() => l10n.somethingWentWrong,
      _ => null,
    };
    String? required(String? value) =>
        value == null || value.isEmpty ? l10n.requiredField : null;

    return Scaffold(
      appBar: AppBar(title: Text(l10n.signIn)),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 400),
            child: Form(
              key: _form,
              child: AutofillGroup(
                child: ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsets.all(16),
                  children: [
                    TextFormField(
                      controller: _email,
                      decoration: InputDecoration(labelText: l10n.email),
                      keyboardType: TextInputType.emailAddress,
                      textInputAction: TextInputAction.next,
                      autofillHints: const [AutofillHints.username],
                      validator: required,
                    ),
                    TextFormField(
                      controller: _password,
                      decoration: InputDecoration(labelText: l10n.password),
                      obscureText: true,
                      autofillHints: const [AutofillHints.password],
                      onFieldSubmitted: (_) => _submit(),
                      validator: required,
                    ),
                    const SizedBox(height: 16),
                    if (error != null)
                      Semantics(
                        liveRegion: true,
                        child: Text(
                          error,
                          style: TextStyle(
                            color: Theme.of(context).colorScheme.error,
                          ),
                        ),
                      ),
                    FilledButton(
                      onPressed: state.isLoading ? null : _submit,
                      child: Text(l10n.signIn),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
```

```dart
// lib/features/auth/presentation/sign_out_button.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../l10n/app_localizations.dart';
import 'auth_view_model.dart';

class SignOutButton extends ConsumerWidget {
  const SignOutButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return IconButton(
      icon: const Icon(Icons.logout),
      tooltip: AppLocalizations.of(context).signOut,
      onPressed: () => ref.read(authViewModelProvider.notifier).signOut(),
    );
  }
}
```

## Routing and startup

These replace `router.dart` and `main.dart` of `references/project-structure.md`. The router, not the features, puts the sign-out button on the orders screen.

```dart
// lib/app/router.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../core/session/session.dart';
import '../features/auth/presentation/login_screen.dart';
import '../features/auth/presentation/sign_out_button.dart';
import '../features/orders/presentation/orders_screen.dart';
import '../l10n/app_localizations.dart';

final routerProvider = Provider<GoRouter>((ref) {
  final signedIn = ValueNotifier(ref.read(sessionProvider));
  ref.listen(sessionProvider, (_, next) => signedIn.value = next);

  final router = GoRouter(
    refreshListenable: signedIn,
    redirect: (_, state) {
      final atLogin = state.matchedLocation == '/login';
      if (!signedIn.value) return atLogin ? null : '/login';
      return atLogin ? '/' : null;
    },
    routes: [
      GoRoute(
        path: '/',
        builder: (_, _) => const OrdersScreen(actions: [SignOutButton()]),
      ),
      GoRoute(path: '/login', builder: (_, _) => const LoginScreen()),
    ],
    errorBuilder: (context, _) => Scaffold(
      body: Center(child: Text(AppLocalizations.of(context).pageNotFound)),
    ),
  );
  ref.onDispose(() {
    router.dispose();
    signedIn.dispose();
  });
  return router;
});
```

```dart
// lib/main.dart
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'app/app.dart';
import 'core/session/session.dart';
import 'core/storage/token_store.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  PlatformDispatcher.instance.onError = (error, stack) {
    debugPrint('Unhandled: $error\n$stack'); // send to crash reporting
    return true;
  };
  // Storage that cannot be read means signed out.
  final stored = await const TokenStore().read().catchError((Object _) => null);
  runApp(
    ProviderScope(
      overrides: [initialSessionProvider.overrideWithValue(stored != null)],
      child: const App(),
    ),
  );
}
```

## Tests

```dart
// test/core/network/auth_interceptor_test.dart
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:my_app/core/network/auth_interceptor.dart';
import 'package:my_app/core/storage/token_store.dart';

typedef Responder = Future<ResponseBody> Function(RequestOptions options);

class FakeAdapter implements HttpClientAdapter {
  FakeAdapter(this.respond);

  final Responder respond;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) => respond(options);

  @override
  void close({bool force = false}) {}
}

class MemoryTokenStore implements TokenStore {
  Tokens? tokens = const Tokens(access: 'expired', refresh: 'r1');

  @override
  Future<Tokens?> read() async => tokens;

  @override
  Future<void> write(Tokens value) async => tokens = value;

  @override
  Future<void> clear() async => tokens = null;
}

ResponseBody json(int status, [Object body = const <String, Object>{}]) =>
    ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );

void main() {
  late MemoryTokenStore store;
  var signedOut = 0;
  var renewals = 0;

  setUp(() {
    store = MemoryTokenStore();
    signedOut = 0;
    renewals = 0;
  });

  Dio client(Future<ResponseBody> Function() refresh) {
    Future<ResponseBody> respond(RequestOptions options) async {
      if (options.path == '/auth/refresh') {
        renewals++;
        return refresh();
      }
      final fresh = options.headers['Authorization'] == 'Bearer fresh';
      return json(fresh ? 200 : 401);
    }

    final options = BaseOptions(baseUrl: 'https://api.test');
    final plain = Dio(options)..httpClientAdapter = FakeAdapter(respond);
    return Dio(options)
      ..httpClientAdapter = FakeAdapter(respond)
      ..interceptors.add(
        AuthInterceptor(
          tokens: store,
          api: plain,
          onSignedOut: () => signedOut++,
        ),
      );
  }

  test('renews once for requests that expired together', () async {
    final dio = client(
      () async => json(200, {
        'data': {'accessToken': 'fresh', 'refreshToken': 'r2'},
      }),
    );

    final responses = await Future.wait([
      dio.get<dynamic>('/me'),
      dio.get<dynamic>('/me'),
    ]);

    expect(responses.map((response) => response.statusCode), [200, 200]);
    expect(renewals, 1);
    expect(store.tokens?.refresh, 'r2');
  });

  test('signs out when the refresh token is refused', () async {
    final dio = client(() async => json(401));

    await expectLater(dio.get<dynamic>('/me'), throwsA(isA<DioException>()));

    expect(store.tokens, isNull);
    expect(signedOut, 1);
  });

  test('stays signed in when renewal cannot reach the API', () async {
    final dio = client(() async => throw const SocketFailure());

    await expectLater(dio.get<dynamic>('/me'), throwsA(isA<DioException>()));

    expect(store.tokens?.refresh, 'r1');
    expect(signedOut, 0);
  });
}

class SocketFailure implements Exception {
  const SocketFailure();
}
```

```dart
// test/features/auth/login_screen_test.dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:my_app/core/errors/app_exception.dart';
import 'package:my_app/features/auth/data/auth_repository.dart';
import 'package:my_app/features/auth/presentation/login_screen.dart';
import 'package:my_app/l10n/app_localizations.dart';

import '../../accessibility.dart';

class FakeAuthRepository implements AuthRepository {
  final attempts = <String>[];

  @override
  Future<void> signIn(String email, String password) async {
    attempts.add(email);
    throw const AppException(AppErrorKind.unauthorized);
  }

  @override
  Future<void> signOut() async {}
}

void main() {
  testWidgets('asks for both fields, then reports a refusal', (tester) async {
    final l10n = lookupAppLocalizations(const Locale('en'));
    final repository = FakeAuthRepository();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [authRepositoryProvider.overrideWithValue(repository)],
        child: const MaterialApp(
          localizationsDelegates: [
            AppLocalizations.delegate,
            ...GlobalMaterialLocalizations.delegates,
          ],
          supportedLocales: AppLocalizations.supportedLocales,
          home: LoginScreen(),
        ),
      ),
    );
    final button = find.widgetWithText(FilledButton, l10n.signIn);

    await tester.tap(button);
    await tester.pump();
    expect(find.text(l10n.requiredField), findsNWidgets(2));
    expect(repository.attempts, isEmpty);

    final email = find.widgetWithText(TextFormField, l10n.email);
    final password = find.widgetWithText(TextFormField, l10n.password);
    await tester.enterText(email, ' ada@example.com ');
    await tester.enterText(password, 'wrong horse battery');
    await tester.tap(button);
    await tester.pumpAndSettle();

    expect(repository.attempts, ['ada@example.com']);
    expect(find.text(l10n.wrongCredentials), findsOneWidget);
    await expectAccessible(tester); // `references/testing.md`
  });
}
```

With sign-in, the app opens on the sign-in screen, so this replaces the integration test of `references/testing.md`:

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

  testWidgets('a new install starts on the sign-in screen', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: App()));
    await tester.pumpAndSettle();

    final l10n = lookupAppLocalizations(const Locale('en'));
    expect(find.text(l10n.email), findsOneWidget);
  });
}
```
