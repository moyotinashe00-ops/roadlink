import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// RoadLink's phone apps use Vantage, the same theme as the dispatch console and the hospital board: a blue-black
/// or steel-white ground, Geologica at light weights, rounded controls and one lime signal for what needs action.
/// Both colourways are designed; the person picks Auto (follow the phone), Light or Dark. Crews often work in
/// daylight glare, when the light colours read better, and at night, when the dark ones do.
@immutable
class RoadLinkPalette {
  const RoadLinkPalette({
    required this.brightness,
    required this.bg,
    required this.surface,
    required this.surfaceAlt,
    required this.border,
    required this.textPrimary,
    required this.textMuted,
    required this.accent,
    required this.live,
    required this.amber,
    required this.alert,
    required this.safe,
    required this.alertDim,
  });

  final Brightness brightness;
  final Color bg, surface, surfaceAlt, border, textPrimary, textMuted, accent, live, amber, alert, safe, alertDim;

  static const dark = RoadLinkPalette(
    brightness: Brightness.dark,
    bg: Color(0xFF0B1217),
    surface: Color(0xFF111A20),
    surfaceAlt: Color(0xFF18232B),
    border: Color(0xFF2E3B46),
    textPrimary: Color(0xFFEDF2F4),
    textMuted: Color(0xFF97A3AC),
    accent: Color(0xFFC5EE4B),
    live: Color(0xFFC5EE4B),
    amber: Color(0xFFF4B522),
    alert: Color(0xFFFF6A58),
    safe: Color(0xFF6FC28B),
    alertDim: Color(0xFF5A1C16),
  );

  static const light = RoadLinkPalette(
    brightness: Brightness.light,
    bg: Color(0xFFF3F6F8),
    surface: Color(0xFFFFFFFF),
    surfaceAlt: Color(0xFFE5EAEE),
    border: Color(0xFFC3CCD3),
    textPrimary: Color(0xFF121A21),
    textMuted: Color(0xFF56626C),
    accent: Color(0xFFB9E33E),
    live: Color(0xFF4A7410),
    amber: Color(0xFF9E6A00),
    alert: Color(0xFFC8372A),
    safe: Color(0xFF237A4B),
    alertDim: Color(0xFFF3C9C3),
  );
}

/// The colours of the palette on screen now. The app sets it from the resolved theme (see [RoadLinkThemeScope]),
/// so every screen reads the right colour for Light or Dark without passing a theme around.
class AppColors {
  AppColors._();
  static RoadLinkPalette _p = RoadLinkPalette.dark;

  static RoadLinkPalette get palette => _p;
  static Brightness get brightness => _p.brightness;

  /// Switch the palette. Returns true when it changed.
  static bool use(Brightness b) {
    final next = b == Brightness.dark ? RoadLinkPalette.dark : RoadLinkPalette.light;
    if (identical(next, _p)) return false;
    _p = next;
    return true;
  }

  static Color get bg => _p.bg; // the ground
  static Color get surface => _p.surface; // a card or well on the ground
  static Color get surfaceAlt => _p.surfaceAlt;
  static Color get border => _p.border; // hairlines and quiet borders
  static Color get textPrimary => _p.textPrimary;
  static Color get textMuted => _p.textMuted;

  /// Text on a lime or amber fill: always dark, in both colourways.
  static const Color ink = Color(0xFF0E131B);

  /// Lime, filled: the primary action, with [ink] text on it.
  static Color get accent => _p.accent;

  /// Lime on dark, olive on light: what is live, selected or current.
  static Color get live => _p.live;

  /// Amber: warnings (late, missing, offline), and a fill under [ink] text.
  static Color get amber => _p.amber;

  /// Triage red and green, used for severity and for danger only.
  static Color get alert => _p.alert;
  static Color get safe => _p.safe;
  static Color get alertDim => _p.alertDim; // the SOS button's pressed state
}

/// Rounded corners: controls and cards at 12, small wells and chips at 8.
class RoadLinkShape {
  RoadLinkShape._();
  static const radius = BorderRadius.all(Radius.circular(12));
  static const small = BorderRadius.all(Radius.circular(8));
  static const rounded = RoundedRectangleBorder(borderRadius: radius);
}

/// Geologica throughout, the Vantage face, at light weights: heads at 300, text at 300 to 400, labels at 500.
/// Heavier weights asked for by older screens are brought down to 500, so the whole app keeps Vantage's quiet
/// voice. If the font cannot load the platform sans stands in, so a font problem never crashes the app.
class RoadLinkFonts {
  RoadLinkFonts._();

  static FontWeight _calm(FontWeight w) => w.index > FontWeight.w500.index ? FontWeight.w500 : w;

  static TextStyle _geo({double? fontSize, FontWeight? fontWeight, double? letterSpacing, Color? color, double? height}) {
    final w = _calm(fontWeight ?? FontWeight.w300);
    try {
      return GoogleFonts.getFont('Geologica',
          fontSize: fontSize, fontWeight: w, letterSpacing: letterSpacing, color: color, height: height,
          fontFeatures: const [FontFeature.tabularFigures()]);
    } catch (_) {
      return TextStyle(fontSize: fontSize, fontWeight: w, letterSpacing: letterSpacing, color: color, height: height);
    }
  }

  /// Heads and figures: Geologica 300 unless a weight is given, tracked in tight.
  static TextStyle display({double? fontSize, FontWeight? fontWeight, double? letterSpacing, Color? color, double? height}) =>
      _geo(fontSize: fontSize, fontWeight: fontWeight ?? FontWeight.w300, letterSpacing: letterSpacing == null ? -0.4 : (letterSpacing > 0.4 ? 0.2 : letterSpacing),
          color: color, height: height);

  /// Running text and labels: Geologica 300 (500 for labels when asked).
  static TextStyle body({double? fontSize, FontWeight? fontWeight, double? letterSpacing, Color? color, double? height}) =>
      _geo(fontSize: fontSize, fontWeight: fontWeight ?? FontWeight.w300, letterSpacing: letterSpacing, color: color, height: height ?? 1.45);
}

class AppTheme {
  AppTheme._();

  static ThemeData dark({Color? accent}) => build(Brightness.dark, accent: accent);
  static ThemeData light({Color? accent}) => build(Brightness.light, accent: accent);

  static ThemeData build(Brightness b, {Color? accent}) {
    final p = b == Brightness.dark ? RoadLinkPalette.dark : RoadLinkPalette.light;
    final fill = accent ?? p.accent;
    final base = (b == Brightness.dark ? ThemeData.dark() : ThemeData.light()).textTheme.apply(
          fontFamily: RoadLinkFonts.body().fontFamily,
          bodyColor: p.textPrimary,
          displayColor: p.textPrimary,
        );
    final hairline = BorderSide(color: p.border);
    OutlineInputBorder field(Color c, [double w = 1]) => OutlineInputBorder(borderRadius: RoadLinkShape.radius, borderSide: BorderSide(color: c, width: w));
    return ThemeData(
      useMaterial3: true,
      brightness: b,
      scaffoldBackgroundColor: p.bg,
      colorScheme: (b == Brightness.dark ? const ColorScheme.dark() : const ColorScheme.light()).copyWith(
        primary: fill,
        onPrimary: AppColors.ink,
        secondary: p.live,
        surface: p.surface,
        onSurface: p.textPrimary,
        error: p.alert,
      ),
      textTheme: base.copyWith(
        displayLarge: RoadLinkFonts.display(fontSize: 34, color: p.textPrimary, height: 1.0, fontWeight: FontWeight.w200),
        headlineMedium: RoadLinkFonts.display(fontSize: 26, color: p.textPrimary, height: 1.05),
        titleLarge: RoadLinkFonts.display(fontSize: 20, color: p.textPrimary, fontWeight: FontWeight.w400),
        bodyLarge: RoadLinkFonts.body(fontSize: 16, color: p.textPrimary),
        bodyMedium: RoadLinkFonts.body(fontSize: 14, color: p.textMuted),
        labelLarge: RoadLinkFonts.body(fontSize: 15, fontWeight: FontWeight.w500),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: p.bg,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        centerTitle: false,
        shape: Border(bottom: hairline),
        titleTextStyle: RoadLinkFonts.display(fontSize: 20, color: p.textPrimary, fontWeight: FontWeight.w400),
        iconTheme: IconThemeData(color: p.textPrimary),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: fill,
          foregroundColor: AppColors.ink,
          disabledBackgroundColor: p.surfaceAlt,
          disabledForegroundColor: p.textMuted,
          elevation: 0,
          minimumSize: const Size(48, 52),
          textStyle: RoadLinkFonts.body(fontSize: 15, fontWeight: FontWeight.w500),
          shape: RoadLinkShape.rounded,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: p.textPrimary,
          backgroundColor: p.surface,
          minimumSize: const Size(48, 52),
          side: hairline,
          textStyle: RoadLinkFonts.body(fontSize: 15, fontWeight: FontWeight.w400),
          shape: RoadLinkShape.rounded,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(foregroundColor: p.live, textStyle: RoadLinkFonts.body(fontSize: 15, fontWeight: FontWeight.w500), shape: RoadLinkShape.rounded),
      ),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(backgroundColor: fill, foregroundColor: AppColors.ink, shape: RoadLinkShape.rounded)),
      chipTheme: ChipThemeData(
        shape: StadiumBorder(side: hairline),
        selectedColor: p.textPrimary,
        backgroundColor: p.surface,
        labelStyle: RoadLinkFonts.body(fontSize: 14, fontWeight: FontWeight.w400, color: p.textPrimary),
        secondaryLabelStyle: RoadLinkFonts.body(fontSize: 14, fontWeight: FontWeight.w500, color: p.bg),
        checkmarkColor: p.bg,
      ),
      cardTheme: CardThemeData(shape: RoundedRectangleBorder(borderRadius: RoadLinkShape.radius, side: hairline), color: p.surface, elevation: 0),
      dialogTheme: DialogThemeData(
        backgroundColor: p.bg,
        shape: RoundedRectangleBorder(borderRadius: const BorderRadius.all(Radius.circular(20)), side: hairline),
        titleTextStyle: RoadLinkFonts.display(fontSize: 22, color: p.textPrimary),
        contentTextStyle: RoadLinkFonts.body(fontSize: 15, color: p.textPrimary),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: p.bg,
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: p.textPrimary,
        contentTextStyle: RoadLinkFonts.body(fontSize: 14, color: p.bg),
        shape: RoadLinkShape.rounded,
        behavior: SnackBarBehavior.floating,
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? AppColors.ink : p.textMuted),
        trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? fill : p.surfaceAlt),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: p.surface,
        contentPadding: const EdgeInsets.all(14),
        border: field(p.textMuted),
        enabledBorder: field(p.textMuted),
        focusedBorder: field(p.live, 2),
        errorBorder: field(p.alert, 2),
        hintStyle: RoadLinkFonts.body(color: p.textMuted),
        labelStyle: RoadLinkFonts.body(color: p.textMuted, fontWeight: FontWeight.w400),
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(color: p.live),
      dividerColor: p.border,
    );
  }
}

/// Auto, Light or Dark, remembered on this phone.
class RoadLinkThemeController extends ChangeNotifier {
  RoadLinkThemeController();
  static const _key = 'roadlink.theme';

  ThemeMode _mode = ThemeMode.system;
  ThemeMode get mode => _mode;

  /// Load the saved choice. Any storage problem keeps Auto.
  Future<void> load() async {
    try {
      final saved = await _read();
      _mode = saved == 'light' ? ThemeMode.light : saved == 'dark' ? ThemeMode.dark : ThemeMode.system;
      notifyListeners();
    } catch (_) {/* keep Auto */}
  }

  Future<void> set(ThemeMode m) async {
    if (m == _mode) return;
    _mode = m;
    notifyListeners();
    try {
      await _write(m == ThemeMode.light ? 'light' : m == ThemeMode.dark ? 'dark' : null);
    } catch (_) {/* the choice still applies until the app closes */}
  }

  /// Auto, then Light, then Dark, then Auto again.
  Future<void> next() => set(_mode == ThemeMode.system ? ThemeMode.light : _mode == ThemeMode.light ? ThemeMode.dark : ThemeMode.system);

  Future<String?> _read() async => (await SharedPreferences.getInstance()).getString(_key);
  Future<void> _write(String? v) async {
    final prefs = await SharedPreferences.getInstance();
    if (v == null) {
      await prefs.remove(_key);
    } else {
      await prefs.setString(_key, v);
    }
  }
}

/// The one controller the whole app shares.
final roadLinkTheme = RoadLinkThemeController();

/// Put this in MaterialApp.builder. It points [AppColors] at the colourway the app resolved (Auto follows the
/// phone) and, when that changes, rebuilds every screen so colours read from [AppColors] update in place without
/// losing where the person was.
class RoadLinkThemeScope extends StatefulWidget {
  const RoadLinkThemeScope({super.key, required this.child});
  final Widget child;

  @override
  State<RoadLinkThemeScope> createState() => _RoadLinkThemeScopeState();
}

class _RoadLinkThemeScopeState extends State<RoadLinkThemeScope> {
  @override
  Widget build(BuildContext context) {
    if (AppColors.use(Theme.of(context).brightness)) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        void mark(Element e) {
          e.markNeedsBuild();
          e.visitChildren(mark);
        }
        (context as Element).visitChildren(mark);
      });
    }
    return widget.child;
  }
}

/// A button that cycles Auto, Light and Dark, with a label a screen reader can say.
class ThemeModeButton extends StatelessWidget {
  const ThemeModeButton({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: roadLinkTheme,
      builder: (context, _) {
        final mode = roadLinkTheme.mode;
        final icon = mode == ThemeMode.light
            ? Icons.light_mode_outlined
            : mode == ThemeMode.dark
                ? Icons.dark_mode_outlined
                : Icons.brightness_auto_outlined;
        final now = mode == ThemeMode.light ? 'Light' : mode == ThemeMode.dark ? 'Dark' : 'Auto';
        final next = mode == ThemeMode.light ? 'Dark' : mode == ThemeMode.dark ? 'Auto' : 'Light';
        return IconButton(
          tooltip: 'Colours: $now. Tap for $next.',
          icon: Icon(icon),
          onPressed: roadLinkTheme.next,
        );
      },
    );
  }
}
