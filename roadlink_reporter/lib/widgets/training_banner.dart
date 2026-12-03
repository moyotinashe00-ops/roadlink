import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// A strip across the top of every screen when the app talks to a practice server (TRAINING_MODE), so nobody
/// believes a practice report brought real help.
class TrainingBanner extends StatelessWidget {
  static const defaultMessage = 'Training server: reports here are practice only. In a real emergency, phone 999.';
  final String message;
  const TrainingBanner({super.key, this.message = defaultMessage});

  /// Puts the banner above [child] and hands the child the screen without the status-bar inset the banner now covers.
  static Widget wrap(BuildContext context, Widget? child, {required bool training}) {
    final body = child ?? const SizedBox.shrink();
    if (!training) return body;
    final mq = MediaQuery.of(context);
    return Column(children: [
      const TrainingBanner(),
      Expanded(child: MediaQuery(data: mq.removePadding(removeTop: true), child: body)),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.amber,
      child: SafeArea(
        bottom: false,
        child: Semantics(
          liveRegion: true,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: SizedBox(
              width: double.infinity,
              child: Text(message, style: RoadLinkFonts.display(fontSize: 13, color: AppColors.ink, letterSpacing: 0, height: 1.3)),
            ),
          ),
        ),
      ),
    );
  }
}
