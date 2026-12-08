/**
 * notify-email plugin: email alerts (SMTP), its settings section and the test email button.
 * The alert texts are written by the core; this plugin only delivers them.
 */
import { EmailNotifier } from './email.js';
import { defaults, validate, restore } from './settings.js';

export default function register(api) {
  api.setting('email', { defaults: defaults(), validate, restore });
  const notifier = new EmailNotifier();
  api.notifier('email', notifier);

  // Plugins tab, notify-email settings: "Send a test email"
  api.route('post', '/email/test', async (req, res) => {
    try {
      await notifier.sendTest();
      res.json({ success: true, to: notifier.opts.to });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });
}
