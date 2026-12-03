import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:roadlink_shared/roadlink_shared.dart';

RoadLinkApi _api(MockClientHandler handler) =>
    RoadLinkApi(baseUrl: 'http://core.test', tokenProvider: () => null, client: MockClient(handler));

void main() {
  group('training server', () {
    test('is recognised from /health, outside /api/v1', () async {
      Uri? asked;
      final api = _api((request) async {
        asked = request.url;
        return http.Response(jsonEncode({'status': 'ok', 'training': true}), 200);
      });
      expect(await api.isTrainingServer(), isTrue);
      expect(asked.toString(), 'http://core.test/health');
    });

    test('a live server, an error or no connection all count as not training', () async {
      expect(await _api((_) async => http.Response(jsonEncode({'status': 'ok'}), 200)).isTrainingServer(), isFalse);
      expect(await _api((_) async => http.Response('oops', 500)).isTrainingServer(), isFalse);
      expect(await _api((_) async => throw http.ClientException('offline')).isTrainingServer(), isFalse);
    });

    testWidgets('the banner sits above the screen only on a practice server', (tester) async {
      Widget app(bool training) => MaterialApp(
            builder: (context, child) => TrainingBanner.wrap(context, child, training: training),
            home: const Scaffold(body: Text('Jobs')),
          );
      await tester.pumpWidget(app(true));
      expect(find.text(TrainingBanner.defaultMessage), findsOneWidget);
      expect(find.text('Jobs'), findsOneWidget);
      await tester.pumpWidget(app(false));
      expect(find.text(TrainingBanner.defaultMessage), findsNothing);
    });
  });
}
