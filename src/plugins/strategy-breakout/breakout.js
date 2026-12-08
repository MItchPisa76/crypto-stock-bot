import { EMA } from 'technicalindicators';
import { last, lastOf, highest, lowest } from '../../strategy/tools.js';

export const BREAKOUT_DEFAULTS = { breakoutEntry: 20, breakoutExit: 10, breakoutTrend: 0 };

/** Buy above the highest close of `breakoutEntry` candles, sell below the lowest of `breakoutExit`. */
export function breakoutSignal(closes, p, { inPosition = false } = {}) {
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
