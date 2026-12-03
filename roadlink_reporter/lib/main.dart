import 'package:flutter/material.dart';

import 'screens/home_screen.dart';
import 'services/report_queue.dart';
import 'theme/app_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Reports saved while there was no signal: load them and start trying to send them.
  try {
    await reportQueue.load();
    reportQueue.startAutoRetry();
  } catch (e) {
    debugPrint('Could not load saved reports: $e');
  }
  runApp(const RoadLinkReporterApp());
}

class RoadLinkReporterApp extends StatelessWidget {
  const RoadLinkReporterApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'RoadLink Reporter',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.dark(),
      home: const HomeScreen(),
    );
  }
}
