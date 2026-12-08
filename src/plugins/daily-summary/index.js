/**
 * daily-summary plugin: the end-of-day summary by email and Telegram.
 * One DailySummary per running bot; it gets the trader's narrow handle once the trader is ready.
 */
import config from '../../config.js';
import { DailySummary, buildDailySummary } from './daily.js';
import { defaults, validate, restore } from './settings.js';

export default function register(api) {
  api.setting('daily', { defaults: defaults(), validate, restore });
  const summary = new DailySummary({ trader: null, channels: [], tz: config.daily.tz });

  // the last day sent is kept in data/state.json (key dailySummaryDay), so a restart never sends it twice
  api.saved('dailySummaryDay', { get: () => summary.lastDay, set: (day) => { summary.lastDay = day; } });
  api.status('daily', () => summary.status());

  api.onTrader((trader) => {
    summary.trader = trader;
    summary.channels = trader.alertChannels();
    summary.start(); // runs while the process runs, even with the bot stopped
    return () => summary.stop();
  });

  const notReady = (res) => res.status(503).json({ success: false, message: 'The bot is still starting.' });
  api.route('get', '/daily-summary', (req, res) => {
    if (!summary.trader) return notReady(res);
    const { title, lines } = buildDailySummary(summary.trader, { tz: summary.tz });
    res.json({ title, text: lines.join('\n'), ...summary.status() });
  });
  api.route('post', '/daily-summary/send', async (req, res) => {
    if (!summary.trader) return notReady(res);
    try {
      res.json({ success: true, sent: await summary.send() });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });
}
