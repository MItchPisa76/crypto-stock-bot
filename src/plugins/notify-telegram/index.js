/**
 * notify-telegram plugin: Telegram alerts, profit alerts with a Close button and commands from the
 * connected chat. The commands act only through the narrow trader handle (close one position, close
 * everything and halt, change the mode); every real-money sale still goes through the core's live desk.
 */
import config from '../../config.js';
import { TelegramNotifier } from './telegram.js';
import { TelegramCommands } from './telegramCommands.js';
import { MoveAlerts } from './moveAlerts.js';
import { defaults, validate, restore } from './settings.js';

export default function register(api) {
  api.setting('telegram', { defaults: defaults(), validate, restore });
  const notifier = new TelegramNotifier({ demo: config.demo });
  api.notifier('telegram', notifier);

  let moves = null;
  let commands = null;
  api.status('telegram', () => ({ ...notifier.status(), ...(commands ? { commands: commands.status() } : {}), ...(moves ? { moves: moves.status() } : {}) }));

  api.onTrader((trader) => {
    moves = new MoveAlerts({ trader, telegram: notifier });
    commands = new TelegramCommands({ notifier, trader, moveAlerts: moves, enabled: config.telegram.commands && !!notifier.opts.token, extra: api.chatCommands(), infoLines: api.chatInfoLines() });
    // profit alerts are checked on every dashboard update
    const off = trader.onUpdate(() => { try { moves.check(); } catch (err) { api.logger.error(`profit alerts: ${err.message}`); } });
    commands.start(); // polled while the process runs, even with the bot stopped
    return () => { off(); commands.stop(); };
  });

  // find the chat of the latest message sent to the bot, and send a test message
  api.route('post', '/telegram/connect', async (req, res) => {
    try {
      res.json({ success: true, ...(await notifier.connect()) });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });
  api.route('post', '/telegram/test', async (req, res) => {
    try {
      await notifier.sendTest();
      res.json({ success: true });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });
}
