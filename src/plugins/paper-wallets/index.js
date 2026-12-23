/**
 * paper-wallets: keep the paper money in two cashes, dollars and euro. The cash itself and the rules for buying from
 * it are in the core (src/executor/wallet.js); this plugin gives it the exchange rate (ECB, once a working day) and
 * the ways to move money: a dialog in the Portfolio view and on the Plugins tab (ui/).
 */
import { LatestRates, RETRY_MS } from '../../brokers/latestRates.js';

export const PANEL = { id: 'portfolio-top', label: 'Paper cash', order: 110 }; // under the cards by currency

export default function register(api) {
  const account = api.config.account.currency;
  const other = account === 'EUR' ? 'USD' : 'EUR';
  const rates = new LatestRates({ demo: !!api.config.demo });
  let trader = null; // the narrow handle, once the trader is ready

  /** Account money for one unit of the other currency: { rate, day, error }; rate null = not known. */
  const latest = async () => {
    const { rates: r, error } = await rates.get(['USD']); // euro for one dollar
    const euro = r.USD?.rate ?? null;
    return { rate: euro === null ? null : account === 'EUR' ? euro : 1 / euro, day: r.USD?.day ?? null, error: error ?? null };
  };

  api.panel(PANEL);
  api.onTrader((t) => {
    trader = t;
    const refresh = async () => {
      if (!t.paperWallets()) return; // one cash: no rate needed
      const { rate, error } = await latest();
      if (rate) t.setPaperWalletRate(rate); // no rate = the last one stays in use
      if (error) api.logger.warn(`[PAPER] ${error}: the euro and dollar cash keep the last known rate`);
    };
    refresh();
    const id = setInterval(refresh, RETRY_MS); // LatestRates keeps a good answer for hours, so this rarely downloads
    id.unref?.();
    return () => clearInterval(id);
  });

  const view = async () => ({ account, other, ...(await latest()), wallets: trader.paperWallets(), cash: trader.paperAccount().stats.cash });
  // every answer is the view after the change, so the dialog can show it; a refused change = 400 with its reason
  const answer = (change) => async (req, res) => {
    if (!trader) return res.status(503).json({ success: false, message: 'The bot is still starting.' });
    try {
      if (change) await change(req.body || {});
      return res.json({ success: true, ...(await view()) });
    } catch (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
  };
  api.route('get', '/paper-wallets', answer());
  // { into: true = from the account's currency into the other, false = back, amount: in the currency it leaves }
  api.route('post', '/paper-wallets/move', answer(async ({ into, amount }) => {
    if (typeof into !== 'boolean') throw new Error('Say which way the money moves (into: true or false).');
    trader.movePaperCash({ into, amount: Number(amount), rate: (await latest()).rate });
  }));
  api.route('post', '/paper-wallets/close', answer(async () => trader.closePaperWallet((await latest()).rate)));
}
