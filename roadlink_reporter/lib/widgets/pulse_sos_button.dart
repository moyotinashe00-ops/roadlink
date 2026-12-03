import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// The single primary action of RoadLink Reporter (SRS CIT-01): one large, unmissable control that reports an
/// accident. It is set as a sign: a square red plate inside a pale 2px frame, the instruction in dark type, readable
/// at arm's length in daylight or at night. It stays still (no looping pulse) and darkens while pressed.
class PulseSosButton extends StatefulWidget {
  final VoidCallback onPressed;
  final String label;

  const PulseSosButton({
    super.key,
    required this.onPressed,
    this.label = 'Report\nan accident',
  });

  @override
  State<PulseSosButton> createState() => _PulseSosButtonState();
}

class _PulseSosButtonState extends State<PulseSosButton> {
  bool _down = false;

  void _set(bool v) {
    if (_down != v) setState(() => _down = v);
  }

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: widget.label.replaceAll('\n', ' '),
      child: GestureDetector(
        onTap: widget.onPressed,
        onTapDown: (_) => _set(true),
        onTapUp: (_) => _set(false),
        onTapCancel: () => _set(false),
        child: Container(
          width: 248,
          height: 248,
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(border: Border.all(color: AppColors.textPrimary, width: 2)),
          child: Container(
            color: _down ? AppColors.alertDim : AppColors.alert,
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('SOS', style: RoadLinkFonts.display(fontSize: 52, height: 1, color: _down ? AppColors.textPrimary : AppColors.ink)),
                Text(
                  widget.label,
                  style: RoadLinkFonts.display(fontSize: 22, height: 1.1, color: _down ? AppColors.textPrimary : AppColors.ink),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
