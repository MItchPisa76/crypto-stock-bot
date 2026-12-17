/**
 * The bias rule (after Andrea Unger, "I sistemi bias"): some hours, weekdays or days of the month tend to move one
 * way. Enter when the window starts, always leave when it ends (or after the maximum holding time).
 * Slots are in the market's own time (src/calendar/slots.js): crypto in UTC, stocks in exchange time.
 * The stop-loss, take-profit and trailing stop stay the bot's own settings, as for every strategy.
 */
import { marketOf, slotOf, inWindow } from '../../calendar/slots.js';

export const MODES = ['hour', 'week', 'monthDay'];

export const BIAS_DEFAULTS = {
  biasMode: 'hour',      // hour of day | weekday + hour | trading day of month
  biasSide: 'long',      // long, or short (only with the short plugin on)
  biasStartDay: 1,       // weekday, 1 = Monday (weekday + hour only)
  biasStartHour: 10,     // hour (hour of day, weekday + hour)
  biasEndDay: 1,
  biasEndHour: 15,
  biasStartTday: 1,      // trading day of the month (trading day only)
  biasEndTday: 4,
  biasMaxHours: 0,       // 0 = no limit besides the window end
};

/** The window as two slots of the mode's kind: { kind, start, end }. */
export function windowOf(p) {
  if (p.biasMode === 'week') return { kind: 'week', start: (p.biasStartDay - 1) * 24 + p.biasStartHour, end: (p.biasEndDay - 1) * 24 + p.biasEndHour };
  if (p.biasMode === 'monthDay') return { kind: 'monthDay', start: p.biasStartTday, end: p.biasEndTday };
  return { kind: 'hour', start: p.biasStartHour, end: p.biasEndHour };
}

/**
 * 'buy' / 'sell' / 'hold'. ctx = { inPosition, side, time, asset, openedAt } (src/strategy/direction.js).
 * Long: buy in the start slot, sell outside the window. Short (asked with side 'short'): the strategy's 'sell'
 * opens it in the start slot and its 'buy' covers it outside the window. No time (an old caller) = hold.
 */
export function biasSignal(closes, p, ctx = {}) {
  if (!(ctx.time > 0)) return 'hold';
  if ((ctx.side || 'long') !== p.biasSide) return 'hold';
  const w = windowOf(p);
  const slot = slotOf(ctx.time, w.kind, marketOf(ctx.asset));
  const tooLong = p.biasMaxHours > 0 && ctx.openedAt > 0 && ctx.time - ctx.openedAt >= p.biasMaxHours * 3_600_000;
  const leave = !inWindow(slot, w.start, w.end) || tooLong;
  const enter = slot === w.start;
  const short = p.biasSide === 'short';
  // a long is asked flat (inPosition false) to enter and held (true) to leave; a short the other way round
  const holding = short ? !ctx.inPosition : ctx.inPosition;
  if (holding) return leave ? (short ? 'buy' : 'sell') : 'hold';
  return enter ? (short ? 'sell' : 'buy') : 'hold';
}
