import { EMA, RSI } from 'technicalindicators';
import { last } from '../../strategy/tools.js';

/**
 * Trend pullback with a chop filter. The idea: trade only with a clear trend, never in a sideways market, and
 * enter after a pullback has ended instead of chasing a candle that already ran.
 *
 * Every option needs a default here and an entry in OPTIONS (index.js).
 */
export const DEFAULTS = {
  tpTrend: 100, // slow EMA: the trend
  tpSlope: 10, // the slow EMA must be higher (lower) than this many candles ago
  tpBand: 0.2, // % the close must be past the slow EMA, so a close sitting on it is no trend
  tpErPeriod: 20, // candles for the efficiency ratio (chop filter)
  tpMinEr: 0.15, // 0 = pure chop, 1 = a straight line; below this no new trade
  tpFast: 20, // fast EMA: the pullback is over when the close is back past it
  tpRsi: 7, // RSI period for the pullback
  tpDip: 40, // a pullback in an uptrend = RSI under this (downtrend: over 100 - this)
  tpLookback: 8, // the pullback must be at most this many candles ago
};

/**
 * Efficiency ratio (Kaufman): net move over the period / sum of all moves in it. Sideways noise gives a value near
 * 0, a clean trend near 1. Closes only.
 */
export function efficiencyRatio(closes, period) {
  if (closes.length < period + 1) return null;
  const tail = closes.slice(-(period + 1));
  let path = 0;
  for (let i = 1; i < tail.length; i++) path += Math.abs(tail[i] - tail[i - 1]);
  return path > 0 ? Math.abs(last(tail) - tail[0]) / path : 0;
}

/** 'up', 'down' or null: the setup on the last closed candle (the same rule mirrored for down). */
export function trendSetup(closes, p) {
  if (closes.length < p.tpTrend + p.tpSlope + 1) return null;
  const slow = EMA.calculate({ period: p.tpTrend, values: closes });
  const fast = EMA.calculate({ period: p.tpFast, values: closes });
  const rsi = RSI.calculate({ period: p.tpRsi, values: closes });
  const er = efficiencyRatio(closes, p.tpErPeriod);
  if (slow.length <= p.tpSlope || !fast.length || rsi.length < p.tpLookback || er === null) return null;
  if (er < p.tpMinEr) return null; // sideways: no trade either way

  const close = last(closes);
  const slowNow = last(slow);
  const slowBefore = slow[slow.length - 1 - p.tpSlope];
  const fastNow = last(fast);
  const recentRsi = rsi.slice(-p.tpLookback);
  const band = p.tpBand / 100;

  const up = close > slowNow * (1 + band) && slowNow > slowBefore
    && Math.min(...recentRsi) < p.tpDip && close > fastNow;
  if (up) return 'up';
  const down = close < slowNow * (1 - band) && slowNow < slowBefore
    && Math.max(...recentRsi) > 100 - p.tpDip && close < fastNow;
  return down ? 'down' : null;
}

/**
 * The rule. Buy on an up setup; sell on a down setup. With a CFD in "long and short" the core opens a short where
 * this says sell and covers where it says buy, so both sides use the same filters. A long is also closed by the
 * core's stop, trailing stop and take-profit, which this strategy counts on: it does not sell on every wobble.
 */
export function trendPullbackSignal(closes, p, { inPosition = false } = {}) {
  const setup = trendSetup(closes, p);
  if (inPosition) return setup === 'down' ? 'sell' : 'hold';
  return setup === 'up' ? 'buy' : 'hold';
}
