/**
 * view-orbit plugin: the Orbit tab of the dashboard. Most of its work is in the dashboard (ui/); the server
 * side says the tab, the preview panel and the chart exist, and gives the past prices behind the tails
 * (tails.js: GET /api/orbit/tails).
 */
import { parseQuery, tailsFor } from './tails.js';

export default function register(api) {
  api.tab({ id: 'orbit', label: 'Orbit', order: 100 });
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
