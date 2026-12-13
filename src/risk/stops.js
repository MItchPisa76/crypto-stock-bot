import { ATR } from 'technicalindicators';

export const STOP_MIN_PCT = 0.002;
export const STOP_MAX_PCT = 0.5;

/**
 * A trailing stop moves only when it gains at least this much (0.2%): the real-money desk replaces its
 * exchange stop no more often than that, and paper follows the same steps so both sell at the same level.
 */
export const TRAIL_STEP = 0.002;

/**
 * The trailing stop level of a paper position after its latest high (or a short's low), moved in TRAIL_STEP
 * steps from the stop in force (fixed or trailing), as the live desk does. null when there is none yet.
 */
export function steppedTrail(p) {
  if (!(p.trailingStopPct > 0)) return null;
  const was = p.trailStop ?? null;
  if (p.short) {
    if (!(p.lowest > 0)) return was;
    const want = p.lowest * (1 + p.trailingStopPct);
    const now = Math.min(p.stop > 0 ? p.stop : Infinity, was ?? Infinity);
    return want < now * (1 - TRAIL_STEP) ? want : was;
  }
  if (!(p.highest > 0)) return was;
  const want = p.highest * (1 - p.trailingStopPct);
  const now = Math.max(p.stop > 0 ? p.stop : 0, was ?? 0);
  return want > now * (1 + TRAIL_STEP) ? want : was;
}

/** The trailing level used: the stepped one for a paper position (it keeps trailStop), else (older saves, real money) the plain one. */
const trailOf = (p, plain) => (p.trailStop !== undefined ? steppedTrail(p) : plain);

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
    const trail = trailOf(p, p.highest * (1 - p.trailingStopPct));
    if (trail > 0 && (!best || trail > best.price)) best = { price: trail, kind: 'trailing-stop' };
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
    const trail = trailOf(p, p.lowest * (1 + p.trailingStopPct));
    if (trail > 0 && (!best || trail < best.price)) best = { price: trail, kind: 'trailing-stop' };
  }
  if (p.runLow > 0 && p.takeProfit > 0) {
    const run = Math.min(p.takeProfit, p.runLow * (1 + (p.takeProfitRunPct || 0)));
    if (!best || run <= best.price) best = { price: run, kind: 'take-profit-run' };
  }
  return best;
}
