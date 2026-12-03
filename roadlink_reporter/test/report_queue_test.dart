import 'package:flutter_test/flutter_test.dart';
import 'package:roadlink_reporter/models/incident.dart';
import 'package:roadlink_reporter/services/api_service.dart';
import 'package:roadlink_reporter/services/report_queue.dart';

Incident draft({String description = 'Two cars', int victims = 2}) => Incident(
      latitude: -17.83,
      longitude: 31.05,
      victimCount: victims,
      severity: Severity.serious,
      description: description,
      status: IncidentStatus.reported,
      createdAt: DateTime(2026, 12, 3, 14, 2),
    );

void main() {
  group('ReportQueue', () {
    late MemoryQueueStore store;
    late List<Incident> sentToServer;
    late Object? failWith;

    ReportQueue build() {
      store = MemoryQueueStore();
      sentToServer = [];
      failWith = null;
      return ReportQueue(
        store: store,
        retryEvery: const Duration(hours: 1), // the tests call flush() themselves
        send: (d) async {
          if (failWith != null) throw failWith!;
          sentToServer.add(d);
          return d.copyWith(id: 'inc-${sentToServer.length}', referenceNumber: 'RL-26000${sentToServer.length}');
        },
      );
    }

    test('a saved report survives an app restart', () async {
      final q = build();
      await q.add(draft(), at: DateTime(2026, 12, 3, 14, 2));
      expect(q.pending, hasLength(1));
      expect(store.items, hasLength(1));

      final restarted = ReportQueue(store: store, send: (d) async => d);
      await restarted.load();
      expect(restarted.pending, hasLength(1));
      expect(restarted.pending.first.draft.victimCount, 2);
      expect(restarted.pending.first.draft.severity, Severity.serious);
      q.dispose();
      restarted.dispose();
    });

    test('sends oldest first when the network is back, and tells dispatch when it was really reported', () async {
      final q = build();
      final sent = <Incident>[];
      q.sent.listen(sent.add);
      await q.add(draft(description: 'first'), at: DateTime(2026, 12, 3, 14, 2));
      await q.add(draft(description: ''), at: DateTime(2026, 12, 3, 14, 5));

      final done = await q.flush();
      expect(done, hasLength(2));
      expect(sentToServer.map((d) => d.description), [
        'first (reported offline at 14:02, sent when signal returned)',
        '(reported offline at 14:05, sent when signal returned)',
      ]);
      expect(q.pending, isEmpty);
      expect(store.items, isEmpty);
      await Future<void>.delayed(Duration.zero);
      expect(sent.map((i) => i.referenceNumber), ['RL-260001', 'RL-260002']);
      q.dispose();
    });

    test('still no signal: nothing is lost and the queue keeps its order', () async {
      final q = build();
      await q.add(draft(description: 'a'));
      await q.add(draft(description: 'b'));
      failWith = ApiException('Could not connect', retryable: true);
      expect(await q.flush(), isEmpty);
      expect(q.pending.map((r) => r.draft.description), ['a', 'b']);
      q.dispose();
    });

    test('a report the server refuses is dropped and explained, so it cannot block the others', () async {
      final q = build();
      await q.add(draft(description: 'refused'));
      failWith = ApiException('Could not create incident: server returned 400. Outside Zimbabwe', retryable: false);
      await q.flush();
      expect(q.pending, isEmpty);
      expect(q.lastRejection, contains('Outside Zimbabwe'));
      q.dispose();
    });

    test('a damaged saved entry is skipped, not fatal', () async {
      final q = build();
      store.items = ['not json', QueuedReport(draft(), DateTime(2026, 12, 3)).encode()];
      await q.load();
      expect(q.pending, hasLength(1));
      q.dispose();
    });
  });
}
