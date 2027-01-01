import { EMA, RSI } from 'technicalindicators';
import { last } from '../../strategy/tools.js';

/**
 * Regime Momentum – selective trend-following.
 *
 * Idea: most losses come from trading sideways markets. This strategy first asks
 * "is the market actually trending?" with Kaufman’s efficiency ratio (net move /
 * total path). Only when the answer is yes does it look for an entry: a controlled
 * pullback that has finished while the slow trend average is still pointing the
 * right way. Exits when the regime collapses hard or the trend is clearly broken
 * (two closes under the slow EMA, or one decisive close while efficiency is already soft).
 *
 * Mirrored for shorts (CFD / long-and-short mode). Stops, trailing stop and
 * take-profit from the core still apply; this strategy does not micro-manage exits.
 *
 * Defaults validated on Bitstamp ETH/EUR and OKX SOL/USDT (1h, 1y+2y compares and
 * walk-forward). Walk-forward did not beat these fixed defaults out of sample.
 *
 * Every option needs a default here and an entry in OPTIONS (index.js).
 */
export const DEFAULTS = {
  // Regime filter (chop vs trend)
  rmErPeriod: 24,   // candles for efficiency ratio
  rmMinEr: 0.28,    // below this = chop, no new trades (0 = off)

  // Trend definition
  rmTrend: 55,      // slow EMA that defines the trend
  rmSlope: 10,      // slow EMA must be higher/lower than this many candles ago
  rmBand: 0.20,     // % the close must sit past the slow EMA (avoids flat price on the line)

  // Pullback / entry timing
  rmFast: 14,       // fast EMA – pullback is over when close is back past it
  rmRsi: 9,         // RSI period for measuring the dip
  rmDip: 38,        // uptrend: RSI went under this; downtrend: over 100 − this
  rmLookback: 6,    // the dip must be at most this many candles ago

  // Momentum confirmation
  rmMomPeriod: 12,  // rate-of-change lookback; 0 = off
  rmMinMom: 0.6,    // minimum % move over momPeriod in the trade direction (0 = off)

  // Exit softness
  rmExitBuffer: 0.25, // % under the slow EMA before a single close counts as a hard break
};

/**
 * Kaufman efficiency ratio: |net move| / sum of absolute moves over `period`.
 * Near 0 = pure noise, near 1 = a straight line. Closes only.
 */
export function efficiencyRatio(closes, period) {
  if (closes.length < period + 1) return null;
  const tail = closes.slice(-(period + 1));
  let path = 0;
  for (let i = 1; i < tail.length; i++) path += Math.abs(tail[i] - tail[i - 1]);
  return path > 0 ? Math.abs(last(tail) - tail[0]) / path : 0;
}

/** Simple rate of change in percent over `period` closes. */
function rateOfChange(closes, period) {
  if (closes.length < period + 1) return null;
  const now = last(closes);
  const then = closes[closes.length - 1 - period];
  return then > 0 ? ((now - then) / then) * 100 : 0;
}

/**
 * 'up', 'down' or null on the last closed candle.
 * Requires a trending regime, a clear trend direction, a recent finished pullback,
 * and (optionally) confirmatory momentum.
 */
export function regimeSetup(closes, p) {
  const need = Math.max(
    p.rmTrend + p.rmSlope + 1,
    p.rmErPeriod + 1,
    p.rmFast + 1,
    p.rmRsi + p.rmLookback,
    p.rmMomPeriod > 0 ? p.rmMomPeriod + 1 : 0,
  );
  if (closes.length < need) return null;

  const er = efficiencyRatio(closes, p.rmErPeriod);
  if (er === null || (p.rmMinEr > 0 && er < p.rmMinEr)) return null; // chop → no trade

  const slow = EMA.calculate({ period: p.rmTrend, values: closes });
  const fast = EMA.calculate({ period: p.rmFast, values: closes });
  const rsi = RSI.calculate({ period: p.rmRsi, values: closes });
  if (slow.length <= p.rmSlope || !fast.length || rsi.length < p.rmLookback) return null;

  const close = last(closes);
  const slowNow = last(slow);
  const slowBefore = slow[slow.length - 1 - p.rmSlope];
  const fastNow = last(fast);
  const recentRsi = rsi.slice(-p.rmLookback);
  const band = p.rmBand / 100;
  const mom = p.rmMomPeriod > 0 ? rateOfChange(closes, p.rmMomPeriod) : null;

  // Uptrend: price above slow EMA, slow EMA rising, recent RSI dip, close back above fast EMA
  const upTrend = close > slowNow * (1 + band) && slowNow > slowBefore;
  const upPullback = Math.min(...recentRsi) < p.rmDip && close > fastNow;
  const upMom = mom === null || mom >= p.rmMinMom;
  if (upTrend && upPullback && upMom) return 'up';

  // Downtrend (mirrored)
  const downTrend = close < slowNow * (1 - band) && slowNow < slowBefore;
  const downPullback = Math.max(...recentRsi) > 100 - p.rmDip && close < fastNow;
  const downMom = mom === null || mom <= -p.rmMinMom;
  if (downTrend && downPullback && downMom) return 'down';

  return null;
}

/**
 * Softer exit rules while in a position:
 * 1. Hard exit when the regime collapses (ER drops well below the entry threshold).
 * 2. Trend break only after two closes under the slow EMA, or one decisive close
 *    (beyond rmExitBuffer) while efficiency is already soft.
 * This gives winners more room and reduces getting shaken out on the first mild dip.
 */
export function regimeExit(closes, p) {
  if (closes.length < p.rmTrend + 2) return false;

  const er = efficiencyRatio(closes, p.rmErPeriod);
  // hard exit when regime collapses
  if (er !== null && p.rmMinEr > 0 && er < p.rmMinEr * 0.7) return true;

  const slow = EMA.calculate({ period: p.rmTrend, values: closes });
  if (slow.length < 2) return false;

  const close = last(closes);
  const prevClose = closes[closes.length - 2];
  const slowNow = last(slow);
  const slowPrev = slow[slow.length - 2];
  const buffer = (p.rmExitBuffer ?? 0.25) / 100;

  const underNow = close < slowNow * (1 - buffer);
  const underPrev = prevClose < slowPrev * (1 - buffer);
  const softEr = er !== null && p.rmMinEr > 0 && er < p.rmMinEr * 0.9;

  // two closes under the (buffered) slow EMA → trend is broken
  if (underNow && underPrev) return true;
  // one decisive close under it while efficiency is already soft
  if (underNow && softEr) return true;

  return false;
}

/**
 * The rule.
 * Buy on an up setup; sell on a down setup or when exit conditions fire while long.
 * With CFD long-and-short the core mirrors sell → short / buy → cover.
 */
export function regimeMomentumSignal(closes, p, { inPosition = false } = {}) {
  if (inPosition) {
    if (regimeExit(closes, p)) return 'sell';
    const setup = regimeSetup(closes, p);
    return setup === 'down' ? 'sell' : 'hold';
  }
  return regimeSetup(closes, p) === 'up' ? 'buy' : 'hold';
}
