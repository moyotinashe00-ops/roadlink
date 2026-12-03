import 'package:flutter/material.dart';

import 'api_client.dart';
import 'field_controller.dart';
import 'theme.dart';
import 'widgets.dart';

class LoginScreen extends StatefulWidget {
  final FieldController controller;
  final String title;
  final String subtitle;
  final IconData icon;
  final Widget? mark;
  const LoginScreen({super.key, required this.controller, required this.title, required this.subtitle, required this.icon, this.mark});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _id = TextEditingController();
  final _pw = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _id.dispose();
    _pw.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.controller.signIn(_id.text.trim(), _pw.text);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final accent = Theme.of(context).colorScheme.primary;
    final message = _error ?? widget.controller.notice;
    return Scaffold(
      body: HudBackground(
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(28),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        widget.mark ??
                            Container(
                              width: 68,
                              height: 68,
                              decoration: BoxDecoration(color: accent, borderRadius: RoadLinkShape.radius),
                              child: Icon(widget.icon, color: AppColors.ink, size: 36),
                            ),
                        const Spacer(),
                        const ThemeModeButton(),
                      ],
                    ),
                    const SizedBox(height: 22),
                    Text('RoadLink', style: Theme.of(context).textTheme.displayLarge),
                    Text(widget.title,
                        style: RoadLinkFonts.display(fontSize: 18, letterSpacing: 0, color: AppColors.textMuted, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 6),
                    Text(widget.subtitle, style: Theme.of(context).textTheme.bodyMedium),
                    const SizedBox(height: 28),
                    TextField(
                      controller: _id,
                      keyboardType: TextInputType.emailAddress,
                      autofillHints: const [AutofillHints.username],
                      decoration: const InputDecoration(labelText: 'Email or phone'),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _pw,
                      obscureText: true,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => _submit(),
                      decoration: const InputDecoration(labelText: 'Password'),
                    ),
                    if (message != null) ...[
                      const SizedBox(height: 14),
                      Text(message, style: RoadLinkFonts.body(color: AppColors.alert)),
                    ],
                    const SizedBox(height: 22),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton(
                        onPressed: _busy ? null : _submit,
                        style: ElevatedButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 18)),
                        child: _busy
                            ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
                            : Text('Sign in', style: RoadLinkFonts.display(fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: 2, color: Colors.white)),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
