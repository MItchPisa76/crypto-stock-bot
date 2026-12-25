/**
 * paper-reset plugin: reset the paper statistics, or start a fresh paper account.
 * The work itself is done by the core (trader.resetPaperStats / freshPaperAccount, paper only);
 * this plugin adds the ways to ask for it: two routes, a status field and two Telegram commands.
 */
import { LatestRates } from '../../brokers/latestRates.js';
import { resetStatsQuestion, resetStatsDone, freshAccountQuestion, freshAccountDone } from './messages.js';

export default function register(api) {
  const rates = new LatestRates({ demo: !!api.config.demo });
  /** Account money for one unit of the other currency, or null while not known. */
  const otherRate = async () => {
    const euro = (await rates.get(['USD'])).rates.USD?.rate; // euro for one dollar
    if (!euro) return null;
    return api.config.account.currency === 'EUR' ? euro : 1 / euro;
  };
  let trader = null; // the narrow handle, once the trader is ready
  api.onTrader((t) => { trader = t; });

  // the dashboard shows the section while this field exists
  api.status('paperReset', () => ({ statsSince: trader?.paperAccount().statsSince ?? null }));

  const notReady = (res) => res.status(503).json({ success: false, message: 'The bot is still starting.' });
  api.route('post', '/paper/reset-stats', (req, res) => {
    if (!trader) return notReady(res);
    res.json({ success: true, stats: trader.resetPaperStats() });
  });
  api.route('post', '/paper/fresh-account', async (req, res) => {
    if (!trader) return notReady(res);
    // `amounts` = { USD, EUR }, one or both: only the paper money of those currencies starts again, each with its amount.
    // With one paper cash, an amount in the other currency opens the second one: only that needs the exchange rate.
    // `amount` (optional) = the new starting cash of the whole account; left out = the same as before
    const amounts = req.body?.amounts;
    const raw = req.body?.amount;
    const amount = raw === undefined || raw === null || raw === '' ? undefined : Number(raw);
    let result;
    try {
      if (amounts) result = trader.resetPaperCash(amounts, { rate: trader.paperWallets() ? undefined : await otherRate() });
      else result = trader.freshPaperAccount({ amount });
    } catch (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
    res.json({ success: true, closed: result.closed, backedUp: !!result.backup });
  });

  api.chatCommand('reset_stats', {
    description: 'Reset the paper statistics',
    confirm: resetStatsQuestion,
    run: (t) => { t.resetPaperStats(); return resetStatsDone(t); },
  });
  api.chatCommand('fresh_account', {
    description: 'Start a fresh paper account',
    confirm: freshAccountQuestion,
    run: (t) => freshAccountDone(t, t.freshPaperAccount()),
  });
}
