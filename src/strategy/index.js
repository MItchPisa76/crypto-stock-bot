import { SMA, EMA, RSI } from 'technicalindicators';
import { crossoverSignal, warmupCandles as crossoverWarmup, STRATEGY_DEFAULTS as CROSSOVER_DEFAULTS } from './crossover.js';

/**
 * Strategy registry, shared by the live bot and the backtester. Every strategy reads closing prices only
 * and returns 'buy' | 'sell' | 'hold'. Settings are flat keys of the strategy object (`name` picks one):
 *
 *  crossover  type, fastPeriod, slowPeriod, entryWindow, minGap, gapPeriod, trendPeriod, rsiPeriod, rsiBuyMax,
 *             rsiExit, exitOnCross
 *  breakout   breakoutEntry (buy above the highest close of N candles), breakoutExit (sell below the
 *             lowest close of M candles), breakoutTrend (>0: only buy above EMA(n))
 *  dip        dipTrend (only buy above EMA(n)), dipRsiPeriod, dipBuyBelow (buy when RSI is this low),
 *             dipSellAbove (sell when RSI is this high), dipExitPeriod (or sell above SMA(n))
 */

const last = (a, n = 1) => a[a.length - n];
const lastOf = (Ind, period, values) => (values.length >= period ? last(Ind.calculate({ period, values })) ?? null : null);
const highest = (a) => Math.max(...a);
const lowest = (a) => Math.min(...a);

export const BREAKOUT_DEFAULTS = { breakoutEntry: 20, breakoutExit: 10, breakoutTrend: 0 };
export const DIP_DEFAULTS = { dipTrend: 200, dipRsiPeriod: 2, dipBuyBelow: 10, dipSellAbove: 70, dipExitPeriod: 5 };

function breakoutSignal(closes, p, { inPosition = false } = {}) {
  if (closes.length < Math.max(p.breakoutEntry, p.breakoutExit) + 2) return 'hold';
  const close = last(closes);
  if (inPosition) {
    return close < lowest(closes.slice(-p.breakoutExit - 1, -1)) ? 'sell' : 'hold';
  }
  if (close <= highest(closes.slice(-p.breakoutEntry - 1, -1))) return 'hold';
  if (p.breakoutTrend > 0) {
    const trend = lastOf(EMA, p.breakoutTrend, closes);
    if (trend === null || close <= trend) return 'hold';
  }
  return 'buy';
}

function dipSignal(closes, p, { inPosition = false } = {}) {
  if (closes.length < Math.max(p.dipTrend + 1, p.dipExitPeriod + 1, p.dipRsiPeriod + 2)) return 'hold';
  const close = last(closes);
  const rsi = lastOf(RSI, p.dipRsiPeriod, closes);
  if (inPosition) {
    const exitMa = lastOf(SMA, p.dipExitPeriod, closes);
    return (rsi !== null && rsi >= p.dipSellAbove) || (exitMa !== null && close > exitMa) ? 'sell' : 'hold';
  }
  const trend = lastOf(EMA, p.dipTrend, closes);
  return trend !== null && close > trend && rsi !== null && rsi <= p.dipBuyBelow ? 'buy' : 'hold';
}

export const STRATEGIES = {
  crossover: {
    label: 'Follow the trend',
    defaults: CROSSOVER_DEFAULTS,
    signal: crossoverSignal,
    warmup: (p) => crossoverWarmup(p),
    lines(closes, p) {
      const MA = p.type === 'ema' ? EMA : SMA;
      return { smaFast: lastOf(MA, p.fastPeriod, closes), smaSlow: lastOf(MA, p.slowPeriod, closes), rsi: lastOf(RSI, p.rsiPeriod || 14, closes) };
    },
    lineLabels: (p) => [`${(p.type || 'sma').toUpperCase()} ${p.fastPeriod}`, `${(p.type || 'sma').toUpperCase()} ${p.slowPeriod}`],
  },
  breakout: {
    label: 'Breakout',
    defaults: BREAKOUT_DEFAULTS,
    signal: breakoutSignal,
    warmup: (p) => Math.max(p.breakoutEntry, p.breakoutExit) + 2 + (p.breakoutTrend > 0 ? p.breakoutTrend : 0),
    lines(closes, p) {
      const ok = closes.length > Math.max(p.breakoutEntry, p.breakoutExit);
      return {
        smaFast: ok ? lowest(closes.slice(-p.breakoutExit - 1, -1)) : null, // sell below this
        smaSlow: ok ? highest(closes.slice(-p.breakoutEntry - 1, -1)) : null, // buy above this
        rsi: lastOf(RSI, 14, closes),
      };
    },
    lineLabels: (p) => [`Low of ${p.breakoutExit}`, `High of ${p.breakoutEntry}`],
  },
  dip: {
    label: 'Buy dips',
    defaults: DIP_DEFAULTS,
    signal: dipSignal,
    warmup: (p) => Math.max(p.dipTrend + 1, p.dipExitPeriod + 1, p.dipRsiPeriod + 2),
    lines: (closes, p) => ({ smaFast: lastOf(SMA, p.dipExitPeriod, closes), smaSlow: lastOf(EMA, p.dipTrend, closes), rsi: lastOf(RSI, p.dipRsiPeriod, closes) }),
    lineLabels: (p) => [`SMA ${p.dipExitPeriod}`, `EMA ${p.dipTrend} trend`],
  },
};

export const STRATEGY_NAMES = Object.keys(STRATEGIES);

/** Add a strategy from a plugin (api.addStrategy). A name already in use is refused. */
export function registerStrategy(id, def) {
  if (STRATEGIES[id]) throw new Error(`Strategy "${id}" already exists`);
  for (const k of ['label', 'defaults', 'signal', 'warmup', 'lines']) if (!def?.[k]) throw new Error(`Strategy "${id}" needs ${k}`);
  STRATEGIES[id] = def;
  STRATEGY_NAMES.push(id);
}

/** { name, def, p }: the chosen strategy and its settings with defaults filled in. */
export function resolveStrategy(strategy = {}) {
  const name = STRATEGIES[strategy.name] ? strategy.name : 'crossover';
  const def = STRATEGIES[name];
  return { name, def, p: { ...def.defaults, ...strategy } };
}

export function strategySignal(closes, strategy, ctx) {
  const { def, p } = resolveStrategy(strategy);
  return def.signal(closes, p, ctx);
}

export function warmupFor(strategy) {
  const { def, p } = resolveStrategy(strategy);
  return def.warmup(p);
}

/** Two chart lines (smaFast, smaSlow) and an RSI value for the latest close. */
export function indicatorLines(closes, strategy) {
  const { def, p } = resolveStrategy(strategy);
  return def.lines(closes, p);
}

export function describeStrategy(strategy) {
  const { name, def, p } = resolveStrategy(strategy);
  return { name, label: def.label, lines: def.lineLabels(p) };
}
