import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:roadlink_reporter/theme/app_theme.dart';
import 'package:roadlink_reporter/widgets/roadlink_mark.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  tearDown(() async {
    AppColors.use(Brightness.dark);
    await roadLinkTheme.set(ThemeMode.system);
  });

  test('AppColors reads the colourway in use, and text on a fill stays dark in both', () {
    AppColors.use(Brightness.light);
    expect(AppColors.bg, RoadLinkPalette.light.bg);
    expect(AppColors.brightness, Brightness.light);
    AppColors.use(Brightness.dark);
    expect(AppColors.textPrimary, RoadLinkPalette.dark.textPrimary);
    expect(AppColors.ink, const Color(0xFF0E131B));
  });

  testWidgets('the scope points AppColors at the theme the app resolved', (tester) async {
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: ThemeMode.light,
      builder: (context, child) => RoadLinkThemeScope(child: child!),
      home: const Scaffold(body: RoadLinkMark.reporter()),
    ));
    await tester.pump();
    expect(AppColors.brightness, Brightness.light);
    expect(find.byType(RoadLinkMark), findsOneWidget);
  });

  testWidgets('the colours button goes Auto, Light, Dark, then Auto again', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Scaffold(body: ThemeModeButton())));
    expect(roadLinkTheme.mode, ThemeMode.system);
    await tester.tap(find.byType(IconButton));
    await tester.pump();
    expect(roadLinkTheme.mode, ThemeMode.light);
    await tester.tap(find.byType(IconButton));
    await tester.pump();
    expect(roadLinkTheme.mode, ThemeMode.dark);
    await tester.tap(find.byType(IconButton));
    await tester.pump();
    expect(roadLinkTheme.mode, ThemeMode.system);
  });
}
