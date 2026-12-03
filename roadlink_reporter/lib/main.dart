import 'package:flutter/material.dart';

import 'screens/home_screen.dart';
import 'services/api_service.dart';
import 'services/report_queue.dart';
import 'theme/app_theme.dart';
import 'widgets/training_banner.dart';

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

class RoadLinkReporterApp extends StatefulWidget {
  const RoadLinkReporterApp({super.key});

  @override
  State<RoadLinkReporterApp> createState() => _RoadLinkReporterAppState();
}

class _RoadLinkReporterAppState extends State<RoadLinkReporterApp> {
  bool _training = false; // the server is a practice one (TRAINING_MODE): every screen says so

  @override
  void initState() {
    super.initState();
    roadLinkTheme.load();
    final api = ApiService();
    api.isTrainingServer().then((t) {
      api.close();
      if (mounted && t) setState(() => _training = true);
    });
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: roadLinkTheme,
      builder: (context, _) => MaterialApp(
        title: 'RoadLink Reporter',
        debugShowCheckedModeBanner: false,
        themeMode: roadLinkTheme.mode,
        theme: AppTheme.light(),
        darkTheme: AppTheme.dark(),
        builder: (context, child) => RoadLinkThemeScope(child: TrainingBanner.wrap(context, child, training: _training)),
        home: const HomeScreen(),
      ),
    );
  }
}
