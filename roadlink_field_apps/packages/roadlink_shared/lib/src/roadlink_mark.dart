import 'package:flutter/material.dart';

/// What sits in a mark's station.
enum RoadLinkGlyph { none, arrow, h, bang, chevron, plus }

/// A RoadLink mark: a rounded tile, a route line that bends into a round station, and the part's glyph in the
/// station. The colours are the brand's and stay the same in light and dark.
class RoadLinkMark extends StatelessWidget {
  const RoadLinkMark({
    super.key,
    this.size = 64,
    required this.tile,
    required this.line,
    required this.node,
    required this.glyphColor,
    required this.glyph,
    this.edge,
    this.semanticLabel,
  });

  const RoadLinkMark.reporter({super.key, this.size = 64, this.semanticLabel = 'RoadLink Reporter'})
      : tile = const Color(0xFFE5483A), line = const Color(0xFFEEF1F5), node = const Color(0xFFEEF1F5),
        glyphColor = const Color(0xFFE5483A), glyph = RoadLinkGlyph.bang, edge = null;

  const RoadLinkMark.police({super.key, this.size = 64, this.semanticLabel = 'RoadLink Police'})
      : tile = const Color(0xFF1A2C5B), line = const Color(0xFFEEF1F5), node = const Color(0xFFEEF1F5),
        glyphColor = const Color(0xFF1A2C5B), glyph = RoadLinkGlyph.chevron, edge = null;

  const RoadLinkMark.ambulance({super.key, this.size = 64, this.semanticLabel = 'RoadLink Ambulance'})
      : tile = const Color(0xFFEEF1F5), line = const Color(0xFF0E131B), node = const Color(0xFF0E131B),
        glyphColor = const Color(0xFFEEF1F5), glyph = RoadLinkGlyph.plus, edge = const Color(0xFF0E131B);

  final double size;
  final Color tile, line, node, glyphColor;
  final RoadLinkGlyph glyph;
  final Color? edge;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final mark = SizedBox(width: size, height: size, child: CustomPaint(painter: _MarkPainter(this)));
    final label = semanticLabel;
    return label == null ? ExcludeSemantics(child: mark) : Semantics(label: label, image: true, child: ExcludeSemantics(child: mark));
  }
}

class _MarkPainter extends CustomPainter {
  _MarkPainter(this.m);
  final RoadLinkMark m;

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width / 48;
    canvas.save();
    canvas.scale(s);
    final tile = RRect.fromRectAndRadius(const Rect.fromLTWH(0, 0, 48, 48), const Radius.circular(11));
    canvas.clipRRect(tile);
    canvas.drawRect(const Rect.fromLTWH(0, 0, 48, 48), Paint()..color = m.tile);

    Paint stroke(Color c, double w) => Paint()
      ..color = c
      ..style = PaintingStyle.stroke
      ..strokeWidth = w
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    final route = Path()
      ..moveTo(14, 52)
      ..lineTo(14, 30)
      ..arcToPoint(const Offset(26, 18), radius: const Radius.circular(12))
      ..lineTo(27, 18);
    canvas.drawPath(route, stroke(m.line, 3.4));
    canvas.drawCircle(const Offset(35, 18), 8.6, Paint()..color = m.node);

    final g = stroke(m.glyphColor, 2.2);
    final path = Path();
    if (m.glyph == RoadLinkGlyph.arrow) {
      path
        ..moveTo(32, 21)
        ..lineTo(38, 15)
        ..moveTo(33.5, 15)
        ..lineTo(38, 15)
        ..lineTo(38, 19.5);
    } else if (m.glyph == RoadLinkGlyph.h) {
      path
        ..moveTo(32.2, 14.3)
        ..lineTo(32.2, 21.7)
        ..moveTo(37.8, 14.3)
        ..lineTo(37.8, 21.7)
        ..moveTo(32.2, 18)
        ..lineTo(37.8, 18);
    } else if (m.glyph == RoadLinkGlyph.bang) {
      path
        ..moveTo(35, 14)
        ..lineTo(35, 18.6);
      canvas.drawCircle(const Offset(35, 21.6), 1.25, Paint()..color = m.glyphColor);
    } else if (m.glyph == RoadLinkGlyph.chevron) {
      path
        ..moveTo(31.6, 20.4)
        ..lineTo(35, 16.4)
        ..lineTo(38.4, 20.4);
    } else if (m.glyph == RoadLinkGlyph.plus) {
      path
        ..moveTo(35, 14)
        ..lineTo(35, 22)
        ..moveTo(31, 18)
        ..lineTo(39, 18);
    }
    canvas.drawPath(path, g);
    canvas.restore();

    final edge = m.edge;
    if (edge != null) {
      canvas.drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTWH(0.9 * s, 0.9 * s, 46.2 * s, 46.2 * s), Radius.circular(10.1 * s)),
        Paint()
          ..color = edge
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.8 * s,
      );
    }
  }

  @override
  bool shouldRepaint(_MarkPainter old) => old.m.tile != m.tile || old.m.glyph != m.glyph || old.m.edge != m.edge;
}
