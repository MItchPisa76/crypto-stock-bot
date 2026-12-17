/**
 * bias-study plugin (after Andrea Unger, "I sistemi bias"): the Bias view in the chart switch (ui/) and
 * GET /api/bias?id=&kind=&days=&parts=&timeframe=, which studies one asset's history per time slot and tests the
 * best window on unseen data (study.js, windows.js, walk.js, report.js; run in worker.js). Nothing is computed
 * until the view asks. npm run bias does the same in the terminal (cli.js). Read only: it never trades.
 */
import { compareCandles } from '../../backtest/history.js';
import { strategyParamsAs } from '../../assets.js';
import { timeframeToMs } from '../../utils/time.js';
import { resolveStrategy, STRATEGY_NAMES } from '../../strategy/index.js';
import { parseQuery } from './query.js';
import { sideFor } from './report.js';
import { windowFromValues } from './windows.js';

const KEEP_MS = 10 * 60_000; // a finished answer is reused for 10 minutes
const KEEP_MAX = 20;

function inWorker(data) {
  return import('worker_threads').then(({ Worker }) => new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.js', import.meta.url), { workerData: data });
    w.once('message', (m) => (m.ok ? resolve(m.result) : reject(new Error(m.message))));
    w.once('error', reject);
    w.once('exit', (code) => code !== 0 && reject(new Error(`Bias study stopped (code ${code})`)));
  }));
}

export default function register(api) {
  api.chart({ id: 'bias', label: 'Bias', order: 4 });

  let trader = null;
  api.onTrader((t) => { trader = t; });
  const kept = new Map(); // key -> { at, answer }
  let busy = false;

  api.route('get', '/bias', async (req, res) => {
    const q = parseQuery(req.query);
    if (q.error) return res.status(400).json({ success: false, message: q.error });
    const asset = trader?.assets().find((a) => a.id === q.id);
    if (!asset) return res.status(400).json({ success: false, message: 'Unknown asset' });
    const key = JSON.stringify(q);
    const old = kept.get(key);
    if (old && Date.now() - old.at < KEEP_MS) return res.json(old.answer);
    if (busy) return res.status(429).json({ success: false, message: 'A bias study is already running: try again in a moment.' });
    busy = true;
    try {
      const warnings = [];
      const { candles, params, timeframe } = await compareCandles(asset, q.days, warnings, null, { timeframe: q.timeframe });
      const bias = STRATEGY_NAMES.includes('bias') ? resolveStrategy(strategyParamsAs(asset, 'bias')).p : null; // with its defaults
      const direction = trader.directionOf(asset.id);
      const result = await inWorker({
        candles, asset, kind: q.kind, parts: q.parts, timeframeMs: timeframeToMs(timeframe), side: sideFor(direction),
        baseOpts: { strategy: bias || {}, risk: params.risk, timeframe, symbol: asset.symbol, assetType: asset.type, leverage: 1, startingEquity: 10_000 },
      });
      const answer = {
        success: true, asset: asset.id, kind: q.kind, days: q.days, timeframe, direction, warnings, ...result,
        strategy: { name: params.strategy.name, window: windowFromValues(bias), inUse: params.strategy.name === 'bias' },
      };
      kept.set(key, { at: Date.now(), answer });
      if (kept.size > KEEP_MAX) kept.delete(kept.keys().next().value);
      res.json(answer);
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    } finally {
      busy = false;
    }
  });
}
