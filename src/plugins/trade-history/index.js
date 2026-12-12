/**
 * trade-history plugin: in the Portfolio view, a click on a closed trade draws its price over its life in place
 * of the account value chart (ui/). The server side gives the prices: history.js, GET /api/trade-history.
 */
import { fetchClosedCandles } from '../../exchange/data.js';
import { makeHistory, parseQuery } from './history.js';

export default function register(api) {
  // the chart of one closed trade, in the Portfolio view (App.jsx place 'portfolio-trade')
  api.panel({ id: 'portfolio-trade', label: 'Trade history' });

  let trader = null;
  api.onTrader((t) => { trader = t; });
  const tradeHistory = makeHistory(fetchClosedCandles);
  api.route('get', '/trade-history', async (req, res) => {
    const q = parseQuery(req.query);
    if (!q) return res.status(400).json({ success: false, message: 'Give the asset id and the open and close times.' });
    res.json(await tradeHistory(trader, q));
  });
}
