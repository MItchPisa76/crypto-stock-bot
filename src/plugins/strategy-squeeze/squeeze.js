import { EMA, SMA } from 'technicalindicators';
import { last } from '../../strategy/tools.js';

/**
 * Squeeze breakout, made with oil in mind. Oil often goes quiet (narrow range before an OPEC meeting or the weekly
 * inventory report) and then moves hard one way. This waits for that quiet spell, measured by the width of the
 * Bollinger bands, and trades the first close outside the bands in the direction of the trend.
 *
 * Every option needs a default here and an entry in OPTIONS (index.js).
 */
export const DEFAULTS = {
  sqPeriod: 20, // candles in the Bollinger bands
  sqWidth: 2, // band width in standard deviations
  sqHistory: 120, // the squeeze is judged against the band width of this many candles
  sqQuiet: 65, // a squeeze = the band width under this % of its usual (median) width in that history
  sqRecent: 6, // the squeeze must have been at most this many candles ago
  sqTrend: 50, // EMA: buy breakouts only above it, sell breakouts only below it (0 = no trend filter)
};

/** Band width (upper - lower) / middle for each candle that has a full period, oldest first. */
export function bandWidths(closes, period, width) {
  const out = [];
  for (let end = period; end <= closes.length; end++) {
    const win = closes.slice(end - period, end);
    const mean = win.reduce((a, b) => a + b, 0) / period;
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / period);
    out.push(mean > 0 ? (2 * width * sd) / mean : 0);
  }
  return out;
}

/** 'up', 'down' or null: a breakout out of a recent squeeze on the last closed candle. */
export function squeezeBreakout(closes, p) {
  if (closes.length < p.sqPeriod + p.sqHistory || closes.length < p.sqTrend + 1) return null;
  const widths = bandWidths(closes.slice(-(p.sqPeriod + p.sqHistory - 1)), p.sqPeriod, p.sqWidth);
  // the usual width = the median of the history; quiet = under sqQuiet % of it
  const sorted = widths.slice().sort((a, b) => a - b);
  const quiet = sorted[Math.floor((sorted.length - 1) / 2)] * (p.sqQuiet / 100);
  // checked on the candles before this one: the breakout candle itself widens the bands
  const before = widths.slice(-(p.sqRecent + 1), -1);
  if (!before.some((w) => w < quiet)) return null;

  const close = last(closes);
  const win = closes.slice(-p.sqPeriod);
  const mid = last(SMA.calculate({ period: p.sqPeriod, values: win }));
  const sd = Math.sqrt(win.reduce((a, b) => a + (b - mid) ** 2, 0) / p.sqPeriod);
  const trend = p.sqTrend > 0 ? last(EMA.calculate({ period: p.sqTrend, values: closes })) : null;

  if (close > mid + p.sqWidth * sd && (trend === null || close > trend)) return 'up';
  if (close < mid - p.sqWidth * sd && (trend === null || close < trend)) return 'down';
  return null;
}

/**
 * The rule: buy on an upward breakout, sell on a downward one. In "long and short" a sell opens a short (the core
 * mirrors it). A position is closed by the opposite breakout or, more often, by the core's stop, trailing stop and
 * take-profit, which this strategy counts on.
 */
export function squeezeSignal(closes, p, { inPosition = false } = {}) {
  const move = squeezeBreakout(closes, p);
  if (inPosition) return move === 'down' ? 'sell' : 'hold';
  return move === 'up' ? 'buy' : 'hold';
}
