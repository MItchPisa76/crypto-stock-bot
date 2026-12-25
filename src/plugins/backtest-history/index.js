/**
 * backtest-history plugin: keeps every strategy comparison of the Backtest tab (the core's 'backtest' event) with
 * its date and time and a short text of each strategy's options (summary.js), so runs can be compared later.
 * Saved in data/backtest-history.json (store.js; memory only in demo). Shows as the panel 'backtest-history'
 * under the comparison (ui/), read through GET /api/backtest-history.
 */
import { STRATEGIES, optionsOf, defaultsOf } from '../../strategy/index.js';
import { entryFrom } from './summary.js';
import { HistoryStore, HISTORY_FILE } from './store.js';

/** A strategy's option list and defaults, or null when it is not loaded. */
const describe = (name) => {
  const def = STRATEGIES[name];
  return def ? { options: optionsOf(def), defaults: defaultsOf(def) } : null;
};

export default function register(api) {
  api.panel({ id: 'backtest-history', label: 'Backtest history' });
  const store = new HistoryStore({ file: api.config.demo ? null : HISTORY_FILE });

  let trader = null; // the narrow handle, once the trader is ready
  api.onTrader((t) => { trader = t; });
  /** The saved runs, without the assets of a currency that is switched off (they stay in the file). */
  const shown = () => store.list().filter((r) => !trader?.isHidden(r.asset));

  api.on('backtest', (e) => store.add(entryFrom(e, describe)));

  api.route('get', '/backtest-history', (req, res) => res.json({ runs: shown() }));

  // {"ids": ["1765600000000"]} deletes those runs, {"all": true} every run shown
  api.route('post', '/backtest-history/delete', (req, res) => {
    const body = req.body || {};
    if (body.all === true) return res.json({ success: true, deleted: store.remove(shown().map((r) => r.id)) });
    const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === 'string') : [];
    if (!ids.length) return res.status(400).json({ success: false, message: 'Give the ids of the runs to delete, or all: true.' });
    res.json({ success: true, deleted: store.remove(ids) });
  });
}
