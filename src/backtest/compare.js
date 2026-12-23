import { runBacktest } from './engine.js';
import { STRATEGIES, STRATEGY_NAMES, describeStrategy, warmupFor } from '../strategy/index.js';
import { computeMetrics } from './metrics.js';
import config from '../config.js';
import { signalSettings } from '../strategy/signals.js';

/** Keep at most `max` points of an equity curve (for the dashboard). */
function thin(curve, max = 300) {
  if (curve.length <= max) return curve;
  const step = curve.length / max;
  const out = [];
  for (let i = 0; i < max; i++) out.push(curve[Math.floor(i * step)]);
  out.push(curve[curve.length - 1]);
  return out;
}

/**
 * Buy at the first candle's open, hold to the last close (one fee each way), measured like a strategy.
 * The yardstick in the comparison: same money, same fee, no stops.
 */
export function buyAndHold(candles, { startingEquity = 10_000, feePct = 0, timeframe = config.crypto.timeframe, assetType = 'crypto' } = {}) {
  if (candles.length < 2) return null;
  const qty = (startingEquity * (1 - feePct)) / candles[0].open;
  const equityCurve = candles.map(c => ({ t: c.timestamp, equity: qty * c.close }));
  equityCurve[equityCurve.length - 1].equity *= 1 - feePct;
  const finalEquity = equityCurve[equityCurve.length - 1].equity;
  const roundTrips = [{ pnl: finalEquity - startingEquity, pnlPct: (finalEquity / startingEquity - 1) * 100, reason: 'end-of-test' }];
  return { metrics: computeMetrics({ equityCurve, roundTrips, candles, timeframe, assetType, startingEquity, exposureCandles: candles.length, feePct }), equityCurve };
}

/**
 * Run every strategy on the same candles with the same costs and risk settings.
 * Each one is measured on the whole period and, separately, on the most recent third
 * (with the earlier candles as warm-up): a strategy that only worked long ago shows up there.
 * Note: each strategy runs with its own settings (strategyOf: with its position signals), not tuned - use --walkforward for that.
 */
/**
 * The settings of strategy `name` in a comparison: that strategy's own values from `strategyParams` when given
 * (the server and `--saved` pass each strategy's full settings there), else the shared `strategy`.
 * Not both: the shared one is the shown strategy's, and its options (the signals' too) must not reach the others.
 */
export function strategyOf(baseOpts, name) {
  const own = baseOpts.strategyParams?.[name];
  return { ...(own || baseOpts.strategy || {}), name };
}

/** The stops, targets and costs every strategy ran with (fractions, 0.02 = 2%). */
function riskUsed(r) {
  const { stopLossPct, stopAtrMult, takeProfitPct, trailingStopPct, takeProfitRunPct, feePct, slippagePct, spreadPct, commission } = r;
  return {
    stopLossPct, stopAtrMult, takeProfitPct, trailingStopPct, takeProfitRunPct, feePct, slippagePct,
    ...(spreadPct > 0 ? { spreadPct } : {}), ...(commission ? { commission } : {}), // only when the asset has them
  };
}

/** Trades ended by each position signal (signals plugin): { signal name: trades }. */
export function signalCounts(trades) {
  const out = {};
  for (const t of trades) if (t.signal) out[t.signal] = (out[t.signal] || 0) + 1;
  return out;
}

const round2 = (v) => Math.round(v * 100) / 100;
/** The sales of a run, small: [{ time, pnl }] (profit after fees, in the test's money), oldest first. */
export const closedOf = (trades) => (trades || []).map((t) => ({ time: t.exitTime, pnl: round2(t.pnl) }));

export function compareStrategies(candles, baseOpts = {}, { names = STRATEGY_NAMES } = {}) {
  const n = candles.length;
  const recentFrom = Math.floor((n * 2) / 3);
  const rows = names.map((name) => {
    const strategy = strategyOf(baseOpts, name);
    const full = runBacktest(candles, { ...baseOpts, strategy });
    const recent = runBacktest(candles, { ...baseOpts, strategy, tradeFrom: Math.max(recentFrom, Math.min(n - 1, warmupFor(strategy))) });
    const d = describeStrategy(strategy);
    return {
      name, label: d.label,
      metrics: full.metrics,
      recent: recent.metrics,
      halted: full.halted,
      signals: signalCounts(full.trades),
      closed: closedOf(full.trades), // each sale's time and profit (the tax-italy plugin taxes them per year)
      options: strategy, // the values it ran with (the backtest-history plugin keeps a summary of them)
      signalsUsed: signalSettings(strategy), // its position signals in words (shown under its result)
      equityCurve: thin(full.equityCurve),
    };
  });
  const bhOpts = {
    startingEquity: baseOpts.startingEquity ?? 10_000,
    feePct: { ...config.risk, ...(baseOpts.risk || {}) }.feePct,
    timeframe: baseOpts.timeframe ?? config.crypto.timeframe,
    assetType: baseOpts.assetType ?? 'crypto',
  };
  const bhFull = buyAndHold(candles, bhOpts);
  const bhRecent = buyAndHold(candles.slice(recentFrom), bhOpts);
  const benchmark = bhFull && {
    name: 'buyhold', label: 'Buy and hold',
    metrics: bhFull.metrics,
    recent: bhRecent?.metrics ?? bhFull.metrics,
    equityCurve: thin(bhFull.equityCurve),
    // one sale at the end of the test
    closed: [{ time: candles[n - 1].timestamp, pnl: round2(bhFull.equityCurve.at(-1).equity - bhOpts.startingEquity) }],
  };
  const best = rows
    .filter(r => r.metrics.trades >= 5 && r.metrics.totalReturnPct > 0)
    .sort((a, b) => (b.metrics.sharpe ?? -Infinity) - (a.metrics.sharpe ?? -Infinity))[0];
  const notes = [];
  if (!best) notes.push(rows.some(r => r.metrics.trades >= 5) ? 'No strategy made money over this period.' : 'No strategy made at least 5 trades: use more history or smaller candles.');
  for (const r of rows) {
    if (r.halted) notes.push(`${r.label} stopped trading when the ${r.halted === 'max-drawdown' ? 'drawdown limit (MAX_DRAWDOWN_PCT)' : 'daily loss limit (MAX_DAILY_LOSS_PCT)'} was hit, so its result covers only part of the period.`);
  }
  for (const r of rows) {
    if (r.metrics.totalReturnPct > 0 && r.recent.totalReturnPct < 0) notes.push(`${r.label} made money over the whole period but lost in the most recent third.`);
  }
  if (rows.every(r => r.metrics.totalReturnPct < r.metrics.buyHoldReturnPct)) notes.push('Simply buying and holding beat every strategy over this period.');
  notes.push('Each strategy runs with its own settings, position signals included (in the dashboard: the ones saved for this asset; npm run compare: add --saved). A walk-forward test (npm run walkforward) tunes them on past data and checks them on unseen data.');
  return {
    mode: 'compare',
    from: candles[0]?.timestamp, to: candles[n - 1]?.timestamp, candles: n,
    recentFrom: candles[recentFrom]?.timestamp,
    buyHoldReturnPct: rows[0]?.metrics.buyHoldReturnPct ?? null,
    best: best?.name ?? null,
    risk: riskUsed({ ...config.risk, ...(baseOpts.risk || {}) }),
    rows, benchmark, notes,
  };
}

export { STRATEGIES };

/** compareStrategies in a worker thread (used by the server). `names` = only these strategies (default all). */
export function compareInWorker(candles, baseOpts, { names } = {}) {
  return import('worker_threads').then(({ Worker }) => new Promise((resolve, reject) => {
    const w = new Worker(new URL('./compareWorker.js', import.meta.url), { workerData: { candles, baseOpts, ...(names ? { names } : {}) } });
    w.once('message', (m) => (m.ok ? resolve(m.result) : reject(new Error(m.message))));
    w.once('error', reject);
    w.once('exit', (code) => code !== 0 && reject(new Error(`Comparison stopped (code ${code})`)));
  }));
}
