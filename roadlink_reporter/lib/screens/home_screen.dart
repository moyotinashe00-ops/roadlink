import 'dart:async';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/incident.dart';
import '../services/report_queue.dart';
import '../theme/app_theme.dart';
import '../widgets/roadlink_mark.dart';
import '../widgets/hud_background.dart';
import '../widgets/pulse_sos_button.dart';
import 'report_screen.dart';
import 'status_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, this.queue});

  /// Reports waiting for signal. Defaults to the app's queue; tests pass their own.
  final ReportQueue? queue;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  // TODO: replace with the live RoadLink Dispatch centre number.
  static const _dispatchNumber = '999';

  Incident? _activeIncident;
  StreamSubscription<Incident>? _sentSub;
  bool _sending = false;

  ReportQueue get _queue => widget.queue ?? reportQueue;

  @override
  void initState() {
    super.initState();
    // A saved report just reached dispatch: show it as the active report and say so.
    _sentSub = _queue.sent.listen((incident) {
      if (!mounted) return;
      setState(() => _activeIncident = incident);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Saved report sent to dispatch: ${incident.referenceNumber ?? ''}')),
      );
    });
  }

  @override
  void dispose() {
    _sentSub?.cancel();
    super.dispose();
  }

  Future<void> _sendNow() async {
    setState(() => _sending = true);
    final sent = await _queue.flush();
    if (!mounted) return;
    setState(() => _sending = false);
    if (sent.isEmpty && _queue.pending.isNotEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Still no connection. We will keep trying. If someone is badly hurt, call dispatch.')),
      );
    }
  }

  Future<void> _callDispatch() async {
    final uri = Uri(scheme: 'tel', path: _dispatchNumber);
    if (await canLaunchUrl(uri)) await launchUrl(uri);
  }

  Future<void> _openReportFlow() async {
    final result = await Navigator.of(context).push<Incident>(
      MaterialPageRoute(builder: (_) => const ReportScreen()),
    );
    if (result != null) {
      setState(() => _activeIncident = result);
      _openStatus(result);
    }
  }

  void _openStatus(Incident incident) {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => StatusScreen(incident: incident)),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: HudBackground(
        child: SafeArea(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24),
            child: Column(
              children: [
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const RoadLinkMark.reporter(size: 44),
                        const SizedBox(width: 12),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('RoadLink', style: Theme.of(context).textTheme.displayLarge?.copyWith(fontSize: 28)),
                        Text(
                          'Reporter',
                          style: RoadLinkFonts.display(
                            fontSize: 15,
                            letterSpacing: 0,
                            color: AppColors.textMuted,
                            fontWeight: FontWeight.w400,
                          ),
                        ),
                      ],
                    ),
                      ],
                    ),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const ThemeModeButton(),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(
                        border: Border.all(color: AppColors.border),
                        borderRadius: RoadLinkShape.radius,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text('Harare', style: RoadLinkFonts.body(fontSize: 12, color: AppColors.textMuted)),
                        ],
                      ),
                    ),
                      ],
                    ),
                  ],
                ),
                const Spacer(),
                Text(
                  'Tap to report a road accident',
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
                const SizedBox(height: 18),
                PulseSosButton(onPressed: _openReportFlow),
                const SizedBox(height: 28),
                Text(
                  'Your location is captured automatically.\nNo account needed.',
                  textAlign: TextAlign.center,
                  style: RoadLinkFonts.body(fontSize: 13, color: AppColors.textMuted),
                ),
                const Spacer(),
                ListenableBuilder(
                  listenable: _queue,
                  builder: (context, _) => _queue.pending.isEmpty
                      ? const SizedBox.shrink()
                      : Padding(
                          padding: const EdgeInsets.only(bottom: 16),
                          child: _PendingCard(count: _queue.pending.length, sending: _sending, onSendNow: _sendNow),
                        ),
                ),
                if (_activeIncident != null) ...[
                  _ActiveReportCard(
                    incident: _activeIncident!,
                    onTap: () => _openStatus(_activeIncident!),
                  ),
                  const SizedBox(height: 16),
                ],
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: _callDispatch,
                    icon: Icon(Icons.call, color: AppColors.amber),
                    label: Text(
                      'Call the dispatch centre',
                      style: RoadLinkFonts.display(fontWeight: FontWeight.w700, letterSpacing: 1.2, color: AppColors.amber),
                    ),
                    style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 16)),
                  ),
                ),
                const SizedBox(height: 24),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Reports saved without signal, with a button to try again now.
class _PendingCard extends StatelessWidget {
  final int count;
  final bool sending;
  final VoidCallback onSendNow;
  const _PendingCard({required this.count, required this.sending, required this.onSendNow});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: RoadLinkShape.radius,
        border: Border.all(color: AppColors.amber, width: 2),
      ),
      child: Row(
        children: [
          Icon(Icons.cloud_off_rounded, color: AppColors.amber),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  count == 1 ? '1 report waiting for signal' : '$count reports waiting for signal',
                  style: RoadLinkFonts.display(fontWeight: FontWeight.w800, fontSize: 15, letterSpacing: 1, color: AppColors.amber),
                ),
                Text('Sent automatically when the network is back.', style: RoadLinkFonts.body(fontSize: 12, color: AppColors.textMuted)),
              ],
            ),
          ),
          TextButton(
            onPressed: sending ? null : onSendNow,
            child: sending
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : const Text('Send now'),
          ),
        ],
      ),
    );
  }
}

class _ActiveReportCard extends StatelessWidget {
  final Incident incident;
  final VoidCallback onTap;
  const _ActiveReportCard({required this.incident, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: RoadLinkShape.radius,
          border: Border.all(color: AppColors.border),
        ),
        child: Row(
          children: [
            Icon(Icons.route, color: AppColors.amber),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Active report ${incident.referenceNumber ?? ''}',
                    style: RoadLinkFonts.display(fontWeight: FontWeight.w700, fontSize: 16, color: AppColors.textPrimary),
                  ),
                  Text(incident.statusLabel, style: RoadLinkFonts.body(fontSize: 13, color: AppColors.textMuted)),
                ],
              ),
            ),
            Icon(Icons.chevron_right, color: AppColors.textMuted),
          ],
        ),
      ),
    );
  }
}
