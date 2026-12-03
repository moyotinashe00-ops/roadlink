import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// The screen's paper: one flat Wayfind night colour. No glow, gradient or texture; depth comes from borders.
class HudBackground extends StatelessWidget {
  final Widget child;
  const HudBackground({super.key, required this.child});

  @override
  Widget build(BuildContext context) => ColoredBox(color: AppColors.bg, child: child);
}
