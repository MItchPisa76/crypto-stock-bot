/**
 * view-orbit plugin: the Orbit chart of the dashboard. Most of its work is in the dashboard (ui/); the server
 * side says the Portfolio chart, the preview panel and the one-asset chart exist, and gives the past prices behind the tails
 * (tails.js: GET /api/orbit/tails).
 */
import { parseQuery, tailsFor } from './tails.js';

export default function register(api) {
  // every open position and watched asset, in the Portfolio view's chart switch (next to Account value)
  api.panel({ id: 'portfolio-chart', label: 'Orbit' });
  // the orbit preview of the chosen asset in the Open a position form
  api.panel({ id: 'open-position', label: 'Orbit preview' });
  // the same orbit for the shown asset only, in the chart switch under the asset (after line and candles)
  api.chart({ id: 'orbit', label: 'Orbit', order: 3 });

  let trader = null;
  api.onTrader((t) => { trader = t; });
  api.route('get', '/orbit/tails', (req, res) => {
    if (!trader) return res.json({});
    res.json(tailsFor(trader, parseQuery(req.query.q)));
  });
}
