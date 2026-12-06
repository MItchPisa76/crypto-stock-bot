import { ATR } from 'technicalindicators';

export const STOP_MIN_PCT = 0.002;
export const STOP_MAX_PCT = 0.5;

/** Average true range of the last `period` candles, or null without enough data. */
export function atrOf({ highs = [], lows = [], closes = [] }, period = 14) {
  const n = Math.min(highs.length, lows.length, closes.length);
  if (n < period + 1) return null;
  const take = Math.min(n, period * 4 + 1); // enough for the smoothing to settle
  const v = ATR.calculate({ period, high: highs.slice(-take), low: lows.slice(-take), close: closes.slice(-take) });
  const atr = v[v.length - 1];
  return Number.isFinite(atr) && atr > 0 ? atr : null;
}

/**
 * Stop distance as a fraction of price for a new position.
 * With stopAtrMult > 0 and enough candles: stopAtrMult x ATR(atrPeriod) / price, kept within 0.2%..50%.
 * Otherwise the fixed stopLossPct.
 * Returns { pct, source: 'fixed' | 'atr', atr }.
 */
export function stopDistance(risk, candles, price) {
  const mult = Number(risk.stopAtrMult) || 0;
  if (mult > 0 && price > 0) {
    const atr = atrOf(candles, risk.atrPeriod || 14);
    if (atr !== null) {
      const pct = Math.min(STOP_MAX_PCT, Math.max(STOP_MIN_PCT, (mult * atr) / price));
      return { pct, source: 'atr', atr };
    }
  }
  return { pct: risk.stopLossPct, source: 'fixed', atr: null };
}
