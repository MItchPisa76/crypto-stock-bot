/**
 * When does an asset's market close next, if it is open now?
 *   stocks: the exchange's closing time from the holiday calendar (half days included)
 *   forex:  the weekly close, Friday 17:00 New York time
 *   crypto, and stocks on an exchange without a calendar: null (never closed by this plugin)
 */
import { calendarFor, marketState, EXCHANGES } from '../../calendar/exchanges.js';
import { zonedParts, zonedToUtc } from '../../utils/tz.js';

const FX_TZ = 'America/New_York';

/** { closesAt, market } while the market is open, otherwise null. */
export function closeOf(asset, t) {
  const mic = calendarFor(asset);
  if (!mic) return null;
  if (mic === 'FX') return forexWeeklyClose(t);
  try {
    const s = marketState(mic, t);
    return s.open ? { closesAt: s.closesAt, market: EXCHANGES[mic].name } : null;
  } catch {
    return null; // a year the calendar does not cover: do nothing rather than guess
  }
}

/** Friday 17:00 in New York, when `t` is on that Friday before 17:00; otherwise null. */
export function forexWeeklyClose(t) {
  const p = zonedParts(t, FX_TZ);
  const friday = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() === 5;
  if (!friday) return null;
  const closesAt = zonedToUtc(p.y, p.m, p.d, 17, 0, FX_TZ);
  return t < closesAt ? { closesAt, market: 'Forex (weekly close)' } : null;
}

/** null outside the last `minutes` before the close, otherwise { closesAt, market, minutesLeft }. */
export function inCloseWindow(asset, t, minutes) {
  const c = closeOf(asset, t);
  if (!c || c.closesAt - t > minutes * 60_000) return null;
  return { ...c, minutesLeft: Math.max(0, Math.ceil((c.closesAt - t) / 60_000)) };
}
