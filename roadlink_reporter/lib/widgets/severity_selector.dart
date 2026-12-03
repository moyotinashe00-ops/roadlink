import 'package:flutter/material.dart';
import '../models/incident.dart';
import '../theme/app_theme.dart';

/// Implements CIT-04: a short, predefined severity list the reporter
/// taps instead of typing, since an accurate estimate under stress
/// matters more than a precise medical classification.
class SeveritySelector extends StatelessWidget {
  final Severity value;
  final ValueChanged<Severity> onChanged;

  const SeveritySelector({super.key, required this.value, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    return Row(
      children: Severity.values.map((s) {
        final selected = s == value;
        return Expanded(
          child: GestureDetector(
            onTap: () => onChanged(s),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              margin: const EdgeInsets.symmetric(horizontal: 4),
              padding: const EdgeInsets.symmetric(vertical: 14),
              decoration: BoxDecoration(
                // Square cells; the chosen one fills pale with dark text, like a picked station on the board.
                color: selected ? AppColors.textPrimary : AppColors.surface,
                border: Border.all(color: selected ? AppColors.textPrimary : AppColors.border, width: 2),
                borderRadius: RoadLinkShape.radius,
              ),
              child: Column(
                children: [
                  Icon(s.icon, color: selected ? AppColors.ink : s.color, size: 22),
                  const SizedBox(height: 6),
                  Text(
                    s.label,
                    textAlign: TextAlign.center,
                    style: RoadLinkFonts.body(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: selected ? AppColors.ink : AppColors.textMuted,
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      }).toList(),
    );
  }
}
