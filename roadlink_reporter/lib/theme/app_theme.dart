import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// The Reporter uses the same system as the crew apps (roadlink_shared's theme.dart); keep the two in step.
/// RoadLink's phone apps use Wayfind, the same system as the dispatch console and hospital board, in its "night"
/// colourway: blue-black paper, pale ink, square 2px borders, cobalt for what is live, amber for figures. Crews read
/// these screens in ambulances and patrol cars at night, so the phones stay dark while the desk screens are light.
/// Every colour the apps use lives here.
class AppColors {
  AppColors._();
  static const Color bg = Color(0xFF080B10); // paper
  static const Color surface = Color(0xFF13161D); // a well on the paper
  static const Color surfaceAlt = Color(0xFF1E2229);
  static const Color border = Color(0xFF3E434B); // hairlines and quiet borders
  static const Color ink = Color(0xFF0A0D13); // text on amber or on a light plate
  static const Color textPrimary = Color(0xFFEFF2F5);
  static const Color textMuted = Color(0xFFA6ABB2);

  /// Cobalt, filled: the primary action. White text on it reads at 6:1.
  static const Color accent = Color(0xFF2055E1);

  /// Cobalt, lifted for the dark paper: what is live, selected or current.
  static const Color live = Color(0xFF6193FF);

  /// Amber: figures, and a fill under ink text for anything late or missing.
  static const Color amber = Color(0xFFF4B522);

  /// Triage red and green, used for severity and for danger only.
  static const Color alert = Color(0xFFED4C3D);
  static const Color safe = Color(0xFF54C57A);
  static const Color alertDim = Color(0xFF5A1C16); // the SOS button's pressed state
}

/// Chivo Mono throughout, the Wayfind face (a sober grotesk cut to the fixed cell of a departures board). Tracking
/// is kept tight whatever a caller asks for: signage reads through the face and the borders, never through spacing.
/// If the font cannot load, IBM Plex Mono stands in so a font problem never crashes the app.
class RoadLinkFonts {
  RoadLinkFonts._();

  static double? _tight(double? letterSpacing) => letterSpacing == null ? null : (letterSpacing > 0.3 ? 0.3 : letterSpacing);

  static TextStyle _mono({double? fontSize, FontWeight? fontWeight, double? letterSpacing, Color? color, double? height}) {
    try {
      return GoogleFonts.getFont('Chivo Mono',
          fontSize: fontSize, fontWeight: fontWeight, letterSpacing: _tight(letterSpacing), color: color, height: height,
          fontFeatures: const [FontFeature.tabularFigures()]);
    } catch (_) {
      return GoogleFonts.ibmPlexMono(
          fontSize: fontSize, fontWeight: fontWeight, letterSpacing: _tight(letterSpacing), color: color, height: height);
    }
  }

  /// Heads, figures and buttons: Chivo Mono at 800 unless a weight is given.
  static TextStyle display({double? fontSize, FontWeight? fontWeight, double? letterSpacing, Color? color, double? height}) =>
      _mono(fontSize: fontSize, fontWeight: fontWeight ?? FontWeight.w800, letterSpacing: letterSpacing ?? -0.3, color: color, height: height);

  /// Running text and labels: Chivo Mono at 400 (500 for labels).
  static TextStyle body({double? fontSize, FontWeight? fontWeight, double? letterSpacing, Color? color, double? height}) =>
      _mono(fontSize: fontSize, fontWeight: fontWeight, letterSpacing: letterSpacing, color: color, height: height ?? 1.45);
}

class AppTheme {
  AppTheme._();

  static const _square = RoundedRectangleBorder(borderRadius: BorderRadius.zero);
  static const _bar = 2.0; // Wayfind's border weight

  static ThemeData dark({Color accent = AppColors.accent}) {
    final base = ThemeData.dark().textTheme.apply(
          fontFamily: RoadLinkFonts.body().fontFamily,
          bodyColor: AppColors.textPrimary,
          displayColor: AppColors.textPrimary,
        );
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: AppColors.bg,
      colorScheme: ColorScheme.dark(
        primary: accent,
        onPrimary: Colors.white,
        secondary: AppColors.live,
        surface: AppColors.surface,
        error: AppColors.alert,
      ),
      textTheme: base.copyWith(
        displayLarge: RoadLinkFonts.display(fontSize: 34, color: AppColors.textPrimary, height: 1.0),
        headlineMedium: RoadLinkFonts.display(fontSize: 24, color: AppColors.textPrimary, height: 1.05),
        titleLarge: RoadLinkFonts.display(fontSize: 20, color: AppColors.textPrimary),
        bodyLarge: RoadLinkFonts.body(fontSize: 16, color: AppColors.textPrimary),
        bodyMedium: RoadLinkFonts.body(fontSize: 14, color: AppColors.textMuted),
        labelLarge: RoadLinkFonts.display(fontSize: 15),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: AppColors.bg,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        centerTitle: false,
        shape: const Border(bottom: BorderSide(color: AppColors.textPrimary, width: _bar)),
        titleTextStyle: RoadLinkFonts.display(fontSize: 20, color: AppColors.textPrimary),
        iconTheme: const IconThemeData(color: AppColors.textPrimary),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: accent,
          foregroundColor: Colors.white,
          disabledBackgroundColor: AppColors.surfaceAlt,
          disabledForegroundColor: AppColors.textMuted,
          elevation: 0,
          minimumSize: const Size(48, 52),
          textStyle: RoadLinkFonts.display(fontSize: 15),
          shape: _square,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: AppColors.textPrimary,
          minimumSize: const Size(48, 52),
          side: const BorderSide(color: AppColors.textPrimary, width: _bar),
          textStyle: RoadLinkFonts.display(fontSize: 15),
          shape: _square,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(foregroundColor: AppColors.live, textStyle: RoadLinkFonts.display(fontSize: 15), shape: _square),
      ),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(backgroundColor: accent, foregroundColor: Colors.white, shape: _square)),
      chipTheme: ChipThemeData(
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.zero, side: BorderSide(color: AppColors.border, width: _bar)),
        selectedColor: AppColors.textPrimary,
        backgroundColor: AppColors.surface,
        labelStyle: RoadLinkFonts.body(fontSize: 14, fontWeight: FontWeight.w500),
        secondaryLabelStyle: RoadLinkFonts.body(fontSize: 14, fontWeight: FontWeight.w500, color: AppColors.ink),
        checkmarkColor: AppColors.ink,
      ),
      cardTheme: const CardThemeData(shape: _square, color: AppColors.surface, elevation: 0),
      dialogTheme: DialogThemeData(
        backgroundColor: AppColors.bg,
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.zero, side: BorderSide(color: AppColors.textPrimary, width: _bar)),
        titleTextStyle: RoadLinkFonts.display(fontSize: 20, color: AppColors.textPrimary),
        contentTextStyle: RoadLinkFonts.body(fontSize: 15, color: AppColors.textPrimary),
      ),
      bottomSheetTheme: const BottomSheetThemeData(backgroundColor: AppColors.bg, shape: _square),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: AppColors.textPrimary,
        contentTextStyle: RoadLinkFonts.body(fontSize: 14, color: AppColors.ink),
        shape: _square,
        behavior: SnackBarBehavior.floating,
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : AppColors.textMuted),
        trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? accent : AppColors.surfaceAlt),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: AppColors.surface,
        contentPadding: const EdgeInsets.all(14),
        border: const OutlineInputBorder(borderRadius: BorderRadius.zero, borderSide: BorderSide(color: AppColors.textMuted, width: _bar)),
        enabledBorder: const OutlineInputBorder(borderRadius: BorderRadius.zero, borderSide: BorderSide(color: AppColors.textMuted, width: _bar)),
        focusedBorder: const OutlineInputBorder(borderRadius: BorderRadius.zero, borderSide: BorderSide(color: AppColors.live, width: _bar)),
        errorBorder: const OutlineInputBorder(borderRadius: BorderRadius.zero, borderSide: BorderSide(color: AppColors.alert, width: _bar)),
        hintStyle: RoadLinkFonts.body(color: AppColors.textMuted),
        labelStyle: RoadLinkFonts.body(color: AppColors.textMuted, fontWeight: FontWeight.w500),
      ),
      progressIndicatorTheme: const ProgressIndicatorThemeData(color: AppColors.live),
      dividerColor: AppColors.border,
    );
  }
}
