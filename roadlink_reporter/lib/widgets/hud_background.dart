import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// The screen's ground: one flat Vantage colour for the current colourway. No glow or gradient; depth comes from hairlines.
class HudBackground extends StatelessWidget {
  final Widget child;
  const HudBackground({super.key, required this.child});

  @override
  Widget build(BuildContext context) => ColoredBox(color: AppColors.bg, child: child);
}
