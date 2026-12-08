import { SMA, EMA, RSI } from 'technicalindicators';
import { last, lastOf } from '../../strategy/tools.js';

export const DIP_DEFAULTS = { dipTrend: 200, dipRsiPeriod: 2, dipBuyBelow: 10, dipSellAbove: 70, dipExitPeriod: 5 };

/** Buy when the RSI is very low above the trend EMA; sell when the RSI is high or the close is above SMA(exit). */
export function dipSignal(closes, p, { inPosition = false } = {}) {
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
