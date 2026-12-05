import { SMA, EMA, RSI } from 'technicalindicators';

export const STRATEGY_DEFAULTS = {
  type: 'sma',
  fastPeriod: 9,
  slowPeriod: 21,
  trendPeriod: 0,
  rsiPeriod: 14,
  rsiBuyMax: 100,
  rsiExit: 0,
  exitOnCross: true,
};

const last = (a, n = 1) => a[a.length - n];

/** How many closes are needed before the strategy can produce a signal. */
export function warmupCandles(p) {
  const s = { ...STRATEGY_DEFAULTS, ...p };
  return Math.max(s.slowPeriod + 2, s.trendPeriod > 0 ? s.trendPeriod + 1 : 0, s.rsiPeriod + 2);
}

/**
 * Moving-average crossover with optional filters.
 * Returns 'buy' | 'sell' | 'hold'.
 *
 *  type            sma | ema
 *  trendPeriod     >0: only buy while price is above EMA(trendPeriod)
 *  rsiBuyMax       skip buys when RSI is above this value (100 = off)
 *  rsiExit         sell when RSI reaches this value (0 = off, needs inPosition)
 *  exitOnCross     false: do not sell on the bearish cross (leave via stop / target / trailing)
 */
export function crossoverSignal(closes, params = {}, { inPosition = false } = {}) {
  const p = { ...STRATEGY_DEFAULTS, ...params };
  if (closes.length < p.slowPeriod + 2) return 'hold';

  const MA = p.type === 'ema' ? EMA : SMA;
  const fast = MA.calculate({ period: p.fastPeriod, values: closes });
  const slow = MA.calculate({ period: p.slowPeriod, values: closes });
  if (fast.length < 2 || slow.length < 2) return 'hold';

  const prevFast = last(fast, 2);
  const prevSlow = last(slow, 2);
  const currFast = last(fast);
  const currSlow = last(slow);

  const rsiValues = (p.rsiBuyMax < 100 || p.rsiExit > 0) && closes.length > p.rsiPeriod
    ? RSI.calculate({ period: p.rsiPeriod, values: closes })
    : [];
  const rsi = rsiValues.length ? last(rsiValues) : null;

  // exit on overbought RSI
  if (inPosition && p.rsiExit > 0 && rsi !== null && rsi >= p.rsiExit) return 'sell';

  const crossUp = prevFast <= prevSlow && currFast > currSlow;
  const crossDown = prevFast >= prevSlow && currFast < currSlow;

  if (crossDown && p.exitOnCross) return 'sell';

  if (crossUp) {
    if (p.trendPeriod > 0) {
      const trend = EMA.calculate({ period: p.trendPeriod, values: closes });
      if (!trend.length || closes[closes.length - 1] <= last(trend)) return 'hold';
    }
    if (p.rsiBuyMax < 100 && rsi !== null && rsi > p.rsiBuyMax) return 'hold';
    return 'buy';
  }
  return 'hold';
}
