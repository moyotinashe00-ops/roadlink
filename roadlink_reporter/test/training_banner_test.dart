import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:roadlink_reporter/widgets/training_banner.dart';

Widget _app({required bool training}) => MaterialApp(
      builder: (context, child) => TrainingBanner.wrap(context, child, training: training),
      home: const Scaffold(body: Text('Home')),
    );

void main() {
  testWidgets('a practice server puts the banner above every screen', (tester) async {
    await tester.pumpWidget(_app(training: true));
    expect(find.text(TrainingBanner.defaultMessage), findsOneWidget);
    expect(find.text('Home'), findsOneWidget);
  });

  testWidgets('a live server shows no banner', (tester) async {
    await tester.pumpWidget(_app(training: false));
    expect(find.text(TrainingBanner.defaultMessage), findsNothing);
  });
}
