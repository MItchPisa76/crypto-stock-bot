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
  entryWindow: 5,
  minGap: 0.25,
  gapPeriod: 14,
};

import { last } from '../../strategy/tools.js';

/** How many closes are needed before the strategy can produce a signal. */
export function warmupCandles(p) {
  const s = { ...STRATEGY_DEFAULTS, ...p };
  return Math.max(
    s.slowPeriod + Math.max(1, s.entryWindow) + 1,
    s.trendPeriod > 0 ? s.trendPeriod + 1 : 0,
    s.rsiPeriod + 2,
    s.minGap > 0 ? s.gapPeriod + 1 : 0,
  );
}

/** Average absolute close-to-close move of the last `period` candles (a volatility measure from closes only). */
function averageMove(closes, period) {
  if (closes.length < period + 1) return null;
  let sum = 0;
  for (let i = closes.length - period; i < closes.length; i++) sum += Math.abs(closes[i] - closes[i - 1]);
  return sum / period;
}

/**
 * Moving-average trend following with optional filters.
 * Returns 'buy' | 'sell' | 'hold'.
 *
 * Buys while the fast average is above the slow one, if it crossed above within the last
 * `entryWindow` candles and every filter passes now. So an entry blocked on the cross candle
 * (risk limit, filter, cooldown) can still happen a few candles later, but a trend that started
 * long ago is not bought late. Sells while the fast average is below the slow one (in a position).
 *
 *  type            sma | ema
 *  entryWindow     candles after the cross during which a buy is still allowed (1 = the cross candle only)
 *  minGap          whipsaw filter: fast must be at least minGap x the average candle move above slow (0 = off)
 *  gapPeriod       candles for that average move
 *  trendPeriod     >0: only buy while price is above EMA(trendPeriod)
 *  rsiBuyMax       skip buys when RSI is above this value (100 = off)
 *  rsiExit         sell when RSI reaches this value (0 = off, needs inPosition)
 *  exitOnCross     false: do not sell when fast falls below slow (leave via stop / target / trailing)
 */
export function crossoverSignal(closes, params = {}, { inPosition = false } = {}) {
  const p = { ...STRATEGY_DEFAULTS, ...params };
  const window = Math.max(1, Math.floor(p.entryWindow));
  if (closes.length < p.slowPeriod + 2) return 'hold';

  const MA = p.type === 'ema' ? EMA : SMA;
  const fast = MA.calculate({ period: p.fastPeriod, values: closes });
  const slow = MA.calculate({ period: p.slowPeriod, values: closes });
  if (fast.length < 2 || slow.length < 2) return 'hold';

  const currFast = last(fast);
  const currSlow = last(slow);

  const rsiValues = (p.rsiBuyMax < 100 || p.rsiExit > 0) && closes.length > p.rsiPeriod
    ? RSI.calculate({ period: p.rsiPeriod, values: closes })
    : [];
  const rsi = rsiValues.length ? last(rsiValues) : null;

  if (inPosition) {
    if (p.rsiExit > 0 && rsi !== null && rsi >= p.rsiExit) return 'sell'; // overbought
    if (p.exitOnCross && currFast < currSlow) return 'sell';
    return 'hold';
  }

  if (!(currFast > currSlow)) return 'hold';

  // how many candles ago fast crossed above slow (0 = this candle); fast and slow end on the same close
  let age = -1;
  for (let k = 0; k < window && k + 2 <= Math.min(fast.length, slow.length); k++) {
    if (last(fast, k + 2) <= last(slow, k + 2)) { age = k; break; }
  }
  if (age < 0) return 'hold'; // the trend started too long ago (or before the data)

  if (p.minGap > 0) {
    const move = averageMove(closes, p.gapPeriod);
    if (move === null) return 'hold'; // not enough candles to judge yet
    if (move > 0 && (currFast - currSlow) / move < p.minGap) return 'hold';
  }
  if (p.trendPeriod > 0) {
    const trend = EMA.calculate({ period: p.trendPeriod, values: closes });
    if (!trend.length || last(closes) <= last(trend)) return 'hold';
  }
  if (p.rsiBuyMax < 100 && rsi !== null && rsi > p.rsiBuyMax) return 'hold';
  return 'buy';
}
