import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/incident.dart';
import 'api_service.dart';

/// Where queued reports are kept between app launches. The app uses the phone's preferences store; tests use memory.
abstract class QueueStore {
  Future<List<String>> load();
  Future<void> save(List<String> items);
}

class PrefsQueueStore implements QueueStore {
  static const _key = 'roadlink.pending_reports';

  @override
  Future<List<String>> load() async => (await SharedPreferences.getInstance()).getStringList(_key) ?? const [];

  @override
  Future<void> save(List<String> items) async => (await SharedPreferences.getInstance()).setStringList(_key, items);
}

class MemoryQueueStore implements QueueStore {
  List<String> items = [];

  @override
  Future<List<String>> load() async => List.of(items);

  @override
  Future<void> save(List<String> next) async => items = List.of(next);
}

/// A report that could not be sent because there was no signal (or the server was down).
class QueuedReport {
  final Incident draft;
  final DateTime queuedAt;
  const QueuedReport(this.draft, this.queuedAt);

  String encode() => jsonEncode({...draft.toJson(), 'queued_at': queuedAt.toUtc().toIso8601String()});

  static QueuedReport? decode(String raw) {
    try {
      final j = jsonDecode(raw) as Map<String, dynamic>;
      final queuedAt = DateTime.tryParse(j['queued_at'] as String? ?? '')?.toLocal() ?? DateTime.now();
      final draft = Incident(
        latitude: (j['lat'] as num).toDouble(),
        longitude: (j['lng'] as num).toDouble(),
        victimCount: (j['victim_count'] as num?)?.toInt() ?? 1,
        severity: SeverityX.fromApi(j['severity'] as String? ?? 'serious'),
        description: j['description'] as String? ?? '',
        status: IncidentStatus.reported,
        createdAt: queuedAt,
      );
      return QueuedReport(draft, queuedAt);
    } catch (_) {
      return null; // a damaged entry is dropped rather than blocking every report behind it
    }
  }
}

/// Keeps reports made without signal on the phone and sends them, oldest first, as soon as the network is back.
///
/// Rural roads in Zimbabwe often have no coverage at the crash site. Rather than losing the report, the app saves
/// it, tries again every [retryEvery] and when the user taps "Send now", and tells dispatch in the description when
/// the report was really made. Photos are not kept: they are large, and the report matters more than the picture.
class ReportQueue extends ChangeNotifier {
  ReportQueue({required this.send, QueueStore? store, this.retryEvery = const Duration(seconds: 30)})
      : _store = store ?? PrefsQueueStore();

  /// Sends one report to RoadLink Core and returns the saved incident.
  final Future<Incident> Function(Incident draft) send;
  final Duration retryEvery;
  final QueueStore _store;

  final List<QueuedReport> _pending = [];
  final StreamController<Incident> _sent = StreamController<Incident>.broadcast();
  Timer? _timer;
  bool _flushing = false;

  /// Reports still waiting to go, oldest first.
  List<QueuedReport> get pending => List.unmodifiable(_pending);

  /// Each report the moment it reaches dispatch.
  Stream<Incident> get sent => _sent.stream;

  /// A report the server refused (so it will not be retried), for the home screen to explain.
  String? lastRejection;

  Future<void> load() async {
    _pending
      ..clear()
      ..addAll((await _store.load()).map(QueuedReport.decode).whereType<QueuedReport>());
    notifyListeners();
  }

  Future<void> add(Incident draft, {DateTime? at}) async {
    _pending.add(QueuedReport(draft, at ?? DateTime.now()));
    await _save();
    notifyListeners();
    startAutoRetry();
  }

  /// Try to send everything now. Stops at the first network failure (the rest would fail too). A report the server
  /// rejects outright (for example outside the service area) is dropped and explained, so it cannot block the queue.
  /// Returns the incidents that were sent.
  Future<List<Incident>> flush() async {
    if (_flushing || _pending.isEmpty) return const [];
    _flushing = true;
    final done = <Incident>[];
    try {
      while (_pending.isNotEmpty) {
        final next = _pending.first;
        try {
          final saved = await send(_late(next));
          _pending.removeAt(0);
          done.add(saved);
          _sent.add(saved);
        } on ApiException catch (e) {
          if (e.retryable) break;
          _pending.removeAt(0);
          lastRejection = e.message;
        }
        await _save();
        notifyListeners();
      }
    } finally {
      _flushing = false;
      if (_pending.isEmpty) stopAutoRetry();
    }
    return done;
  }

  void startAutoRetry() {
    if (_timer != null || _pending.isEmpty) return;
    _timer = Timer.periodic(retryEvery, (_) => unawaited(flush()));
  }

  void stopAutoRetry() {
    _timer?.cancel();
    _timer = null;
  }

  /// Dispatch must know the crash happened earlier than the report arrived.
  Incident _late(QueuedReport r) {
    final hh = r.queuedAt.hour.toString().padLeft(2, '0');
    final mm = r.queuedAt.minute.toString().padLeft(2, '0');
    final note = '(reported offline at $hh:$mm, sent when signal returned)';
    final text = r.draft.description.isEmpty ? note : '${r.draft.description} $note';
    return Incident(
      latitude: r.draft.latitude,
      longitude: r.draft.longitude,
      victimCount: r.draft.victimCount,
      severity: r.draft.severity,
      description: text.length > 500 ? text.substring(0, 500) : text,
      status: IncidentStatus.reported,
      createdAt: r.queuedAt,
    );
  }

  Future<void> _save() => _store.save(_pending.map((r) => r.encode()).toList());

  @override
  void dispose() {
    stopAutoRetry();
    _sent.close();
    super.dispose();
  }
}

/// The app's one queue. Loaded and started in main().
final reportQueue = ReportQueue(send: (draft) => _queueApi.submitIncident(draft));
final _queueApi = ApiService();
