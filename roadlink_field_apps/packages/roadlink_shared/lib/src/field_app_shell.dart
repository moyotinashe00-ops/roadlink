import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';

import 'field_controller.dart';
import 'login_screen.dart';
import 'models.dart';
import 'theme.dart';
import 'widgets.dart';

/// Wraps an app in the shared lifecycle: restore session → login gate → the app's own home screen.
/// Both field apps are just this shell plus their role-specific screens.
class FieldAppShell extends StatefulWidget {
  final FieldRole role;
  final String title;
  final String subtitle;
  final Color accent;
  final IconData icon;
  final Widget Function(FieldController controller) home;

  /// The app's mark, shown on the sign-in screen.
  final Widget? mark;

  /// Set at build time:  flutter run --dart-define=ROADLINK_API=http://192.168.1.10:3000
  /// Defaults: 10.0.2.2 on the Android emulator (its alias for the host machine), localhost in a browser.
  static const String _defaultBaseUrl = String.fromEnvironment(
    'ROADLINK_API',
    defaultValue: kIsWeb ? 'http://localhost:3000' : 'http://10.0.2.2:3000',
  );

  final String baseUrl;

  /// Register this phone for push alerts. The app sets this only after Firebase has started successfully.
  final bool enablePush;

  const FieldAppShell({
    super.key,
    required this.role,
    required this.title,
    required this.subtitle,
    required this.accent,
    required this.icon,
    required this.home,
    this.mark,
    this.baseUrl = _defaultBaseUrl,
    this.enablePush = false,
  });

  @override
  State<FieldAppShell> createState() => _FieldAppShellState();
}

class _FieldAppShellState extends State<FieldAppShell> {
  late final FieldController _c;
  final _navKey = GlobalKey<NavigatorState>();
  bool _wasSignedIn = false;
  bool _training = false; // a practice server (TRAINING_MODE): every screen says so

  @override
  void initState() {
    super.initState();
    _c = FieldController(role: widget.role, baseUrl: widget.baseUrl, enablePush: widget.enablePush);
    _c.addListener(_onChange);
    _c.restore();
    roadLinkTheme.load();
    _c.api.isTrainingServer().then((t) {
      if (mounted && t) setState(() => _training = true);
    });
  }

  // If the session ends (expired, disabled) while a screen is open, drop back to the gate.
  void _onChange() {
    if (_wasSignedIn && !_c.signedIn) _navKey.currentState?.popUntil((r) => r.isFirst);
    _wasSignedIn = _c.signedIn;
  }

  @override
  void dispose() {
    _c.removeListener(_onChange);
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: roadLinkTheme,
      builder: (context, _) => MaterialApp(
      title: widget.title,
      debugShowCheckedModeBanner: false,
      navigatorKey: _navKey,
      themeMode: roadLinkTheme.mode,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      builder: (context, child) => RoadLinkThemeScope(child: TrainingBanner.wrap(context, child, training: _training)),
      home: ListenableBuilder(
        listenable: _c,
        builder: (context, _) {
          if (_c.restoring) {
            return const Scaffold(body: HudBackground(child: Center(child: CircularProgressIndicator())));
          }
          if (_c.signedIn) return widget.home(_c);
          return LoginScreen(controller: _c, title: widget.title, subtitle: widget.subtitle, icon: widget.icon, mark: widget.mark);
        },
      ),
    ),
    );
  }
}
