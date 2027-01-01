import { runBacktest } from './engine.js';
import { computeMetrics } from './metrics.js';
import { warmupFor } from '../strategy/index.js';

const STRATEGY_KEYS = new Set([
  'type', 'fastPeriod', 'slowPeriod', 'trendPeriod', 'rsiPeriod', 'rsiBuyMax', 'rsiExit', 'exitOnCross',
  'entryWindow', 'minGap', 'gapPeriod', 'cooldownCandles',
  'breakoutEntry', 'breakoutExit', 'breakoutTrend',
  'dipTrend', 'dipRsiPeriod', 'dipBuyBelow', 'dipSellAbove', 'dipExitPeriod',
  // regime-momentum
  'rmErPeriod', 'rmMinEr', 'rmTrend', 'rmSlope', 'rmBand', 'rmFast', 'rmRsi', 'rmDip', 'rmLookback',
  'rmMomPeriod', 'rmMinMom', 'rmExitBuffer',
  // trend-pullback
  'tpTrend', 'tpSlope', 'tpBand', 'tpErPeriod', 'tpMinEr', 'tpFast', 'tpRsi', 'tpDip', 'tpLookback',
  // squeeze
  'sqPeriod', 'sqWidth', 'sqHistory', 'sqQuiet', 'sqRecent', 'sqTrend',
]);
const RISK_KEYS = new Set(['stopLossPct', 'takeProfitPct', 'trailingStopPct', 'takeProfitRunPct', 'riskPerTradePct', 'maxPositionPct', 'maxOpenPositions', 'stopAtrMult', 'atrPeriod']);

export const DEFAULT_GRID = {
  type: ['sma', 'ema'],
  fastPeriod: [5, 9, 13],
  slowPeriod: [21, 34, 55],
  stopLossPct: [0.02, 0.04],
};

/** Default search grid per strategy (walk-forward / optimize). */
export const DEFAULT_GRIDS = {
  crossover: DEFAULT_GRID,
  breakout: { breakoutEntry: [20, 40, 55], breakoutExit: [10, 20], stopLossPct: [0.03, 0.06] },
  dip: { dipBuyBelow: [5, 10, 20], dipSellAbove: [60, 70, 80], dipTrend: [100, 200], stopLossPct: [0.03, 0.06] },
  // Selective strategy: small grid so 180d trains can still hit min-trades with --min-trades 2
  'regime-momentum': {
    rmMinEr: [0.22, 0.28, 0.34],
    rmTrend: [40, 55, 70],
    rmExitBuffer: [0.15, 0.25, 0.40],
    stopLossPct: [0.025, 0.04],
  },
  'trend-pullback': {
    tpMinEr: [0.15, 0.22, 0.28],
    tpTrend: [55, 100],
    tpDip: [35, 40],
    stopLossPct: [0.03, 0.05],
  },
  squeeze: {
    sqQuiet: [55, 65, 75],
    sqTrend: [0, 50, 55],
    sqRecent: [4, 6, 8],
    stopLossPct: [0.03, 0.05],
  },
};

/** "fastPeriod=5,9;slowPeriod=21,34;type=sma,ema" -> { fastPeriod:[5,9], ... } */
export function parseGrid(text) {
  const grid = {};
  for (const part of text.split(';').map(s => s.trim()).filter(Boolean)) {
    const [key, vals] = part.split('=');
    if (!STRATEGY_KEYS.has(key) && !RISK_KEYS.has(key)) {
      throw new Error(`Unknown grid parameter "${key}". Allowed: ${[...STRATEGY_KEYS, ...RISK_KEYS].join(', ')}`);
    }
    grid[key] = vals.split(',').map(v => {
      v = v.trim();
      if (v === 'true') return true;
      if (v === 'false') return false;
      return Number.isFinite(Number(v)) && v !== '' ? Number(v) : v;
    });
  }
  return grid;
}

export function expandGrid(grid) {
  const keys = Object.keys(grid || {});
  let combos = [{}];
  for (const k of keys) combos = combos.flatMap(c => grid[k].map(v => ({ ...c, [k]: v })));
  // skip impossible combinations
  return combos.filter(c => c.fastPeriod === undefined || c.slowPeriod === undefined || c.fastPeriod < c.slowPeriod);
}

export function applyParams(base, params) {
  const strategy = { ...(base.strategy || {}) };
  const risk = { ...(base.risk || {}) };
  for (const [k, v] of Object.entries(params)) {
    if (STRATEGY_KEYS.has(k)) strategy[k] = v;
    else if (RISK_KEYS.has(k)) risk[k] = v;
  }
  return { ...base, strategy, risk };
}

const OBJECTIVES = {
  sharpe: m => m.sharpe,
  sortino: m => m.sortino,
  return: m => m.totalReturnPct,
  calmar: m => m.calmar ?? -Infinity,
  profitFactor: m => (m.profitFactor === Infinity ? 1e6 : m.profitFactor ?? -Infinity),
};

export function score(metrics, objective = 'sharpe', minTrades = 10) {
  if (!OBJECTIVES[objective]) throw new Error(`objective must be one of: ${Object.keys(OBJECTIVES).join(', ')}`);
  if (metrics.trades < minTrades) return -Infinity;
  return OBJECTIVES[objective](metrics);
}

/** Try every combination on `candles`; best first. */
export function optimize(candles, grid, baseOpts, { objective = 'sharpe', minTrades = 10 } = {}) {
  return expandGrid(grid)
    .map((params) => {
      const res = runBacktest(candles, applyParams(baseOpts, params));
      return { params, metrics: res.metrics, score: score(res.metrics, objective, minTrades) };
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * Walk-forward validation: pick the best parameters on a training window, then measure them on
 * the NEXT unseen window; slide forward and repeat. Only out-of-sample numbers are trustworthy.
 */
export function walkForward(candles, { grid = DEFAULT_GRID, trainBars, testBars, objective = 'sharpe', minTrades = 10, baseOpts = {}, news = null }) {
  if (!(trainBars > 0 && testBars > 0)) throw new Error('trainBars and testBars must be > 0');
  // Missing strategy grid (undefined) -> single combo = base defaults only
  const useGrid = grid && Object.keys(grid).length ? grid : {};
  const folds = [];

  for (let start = 0; start + trainBars + testBars <= candles.length; start += testBars) {
    const trainEnd = start + trainBars;
    const testEnd = trainEnd + testBars;
    const train = candles.slice(start, trainEnd);

    const ranked = optimize(train, useGrid, baseOpts, { objective, minTrades });
    const best = ranked[0];
    const usable = best && best.score > -Infinity;
    const params = usable ? best.params : {};
    const chosen = applyParams(baseOpts, params);

    // give the test window warm-up history from the end of training (not traded, not measured)
    const ctx = Math.min(trainEnd - start, Math.min(1500, Math.max(120, warmupFor({ ...baseOpts.strategy, ...chosen.strategy }) * 3)));
    const slice = candles.slice(trainEnd - ctx, testEnd);
    const oos = runBacktest(slice, { ...chosen, tradeFrom: ctx });
    // the same parameters on the same test window, with the news filter (parameters are never tuned on news)
    const oosNews = news ? runBacktest(slice, { ...chosen, tradeFrom: ctx, news }) : null;

    folds.push({
      index: folds.length,
      trainFrom: candles[start].timestamp,
      trainTo: candles[trainEnd - 1].timestamp,
      testFrom: candles[trainEnd].timestamp,
      testTo: candles[testEnd - 1].timestamp,
      params,
      fallback: !usable, // nothing met minTrades in training: default parameters used
      inSample: best ? best.metrics : null,
      outOfSample: oos.metrics,
      oosEquity: oos.equityCurve,
      oosTrades: oos.trades,
      ...(oosNews ? { outOfSampleNews: oosNews.metrics, oosEquityNews: oosNews.equityCurve, oosTradesNews: oosNews.trades, newsBlocks: oosNews.newsBlocks.length } : {}),
    });
  }

  const summary = summarizeWalkForward(folds, baseOpts);
  const summaryNews = news && folds.length
    ? summarizeWalkForward(folds.map(f => ({ ...f, outOfSample: f.outOfSampleNews, oosEquity: f.oosEquityNews, oosTrades: f.oosTradesNews })), baseOpts)
    : null;
  return { folds, summary, summaryNews };
}

function summarizeWalkForward(folds, baseOpts) {
  if (!folds.length) return null;
  const startingEquity = folds[0].outOfSample.startingEquity;

  // chain the folds into one continuous out-of-sample equity curve
  let mult = 1;
  const curve = [];
  for (const f of folds) {
    for (const p of f.oosEquity) curve.push({ t: p.t, equity: startingEquity * mult * (p.equity / startingEquity) });
    mult *= f.outOfSample.finalEquity / startingEquity;
  }
  const trips = folds.flatMap(f => f.oosTrades);

  const m = computeMetrics({
    equityCurve: curve, roundTrips: trips, candles: [], timeframe: baseOpts.timeframe || '1h',
    assetType: baseOpts.assetType || 'crypto', startingEquity,
    exposureCandles: folds.reduce((s, f) => s + (f.outOfSample.exposurePct / 100) * f.outOfSample.candles, 0),
  });

  const isRet = folds.filter(f => f.inSample).map(f => f.inSample.totalReturnPct);
  const oosRet = folds.map(f => f.outOfSample.totalReturnPct);
  const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

  // buy & hold across the same test windows, chained
  const bh = folds.reduce((acc, f) => acc * (1 + (f.outOfSample.buyHoldReturnPct ?? 0) / 100), 1) - 1;

  const warnings = [...m.warnings.filter(w => !w.includes('buy & hold'))];
  if (m.totalReturnPct < bh * 100) warnings.push('out-of-sample result did not beat buy & hold');
  if (avg(isRet) > 0 && avg(oosRet) < avg(isRet) * 0.5) warnings.push('big gap between in-sample and out-of-sample returns: the parameters are probably overfitted');
  if (folds.some(f => f.fallback)) warnings.push(`${folds.filter(f => f.fallback).length} fold(s) had no parameter set with enough training trades`);

  return {
    metrics: { ...m, buyHoldReturnPct: bh * 100 },
    folds: folds.length,
    profitableFoldsPct: (oosRet.filter(r => r > 0).length / oosRet.length) * 100,
    avgInSampleReturnPct: avg(isRet),
    avgOutOfSampleReturnPct: avg(oosRet),
    warnings,
  };
}
