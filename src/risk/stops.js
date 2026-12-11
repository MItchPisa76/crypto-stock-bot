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

/**
 * The stop a position really sells at now, by the same rule as the paper executor and the live desk:
 * the highest of the fixed stop-loss, the trailing stop (highest price minus trailingStopPct) and, once
 * the take-profit was reached, the run level (runHigh minus takeProfitRunPct, never below the take-profit).
 * Returns { price, kind: 'stop-loss' | 'trailing-stop' | 'take-profit-run' } or null when there is none.
 * Only for showing it (dashboard, Telegram): the executor and the live desk keep their own checks.
 */
export function activeStop(p) {
  if (p.short) return shortStop(p); // the mirror, as the paper executor's #markShort
  let best = p.stop > 0 ? { price: p.stop, kind: 'stop-loss' } : null;
  if (p.trailingStopPct > 0 && p.highest > 0) {
    const trail = p.highest * (1 - p.trailingStopPct);
    if (!best || trail > best.price) best = { price: trail, kind: 'trailing-stop' };
  }
  if (p.runHigh > 0 && p.takeProfit > 0) {
    const run = Math.max(p.takeProfit, p.runHigh * (1 - (p.takeProfitRunPct || 0)));
    if (!best || run >= best.price) best = { price: run, kind: 'take-profit-run' };
  }
  return best;
}

/** A short's stop: the lowest of the fixed stop, the trailing stop (lowest plus trailingStopPct) and the run level. */
function shortStop(p) {
  let best = p.stop > 0 ? { price: p.stop, kind: 'stop-loss' } : null;
  if (p.trailingStopPct > 0 && p.lowest > 0) {
    const trail = p.lowest * (1 + p.trailingStopPct);
    if (!best || trail < best.price) best = { price: trail, kind: 'trailing-stop' };
  }
  if (p.runLow > 0 && p.takeProfit > 0) {
    const run = Math.min(p.takeProfit, p.runLow * (1 + (p.takeProfitRunPct || 0)));
    if (!best || run <= best.price) best = { price: run, kind: 'take-profit-run' };
  }
  return best;
}
