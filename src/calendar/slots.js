/**
 * Time slots in the asset's own market time: hour of day, hour of week, trading day of month, month of year.
 * Shared by the bias strategy (strategy-bias) and the bias study (bias-study), so both count slots the same way.
 * Crypto uses UTC; stocks use the exchange's time zone (daylight saving included) and its trading days; forex
 * uses New York time and weekdays.
 */
import { calendarFor, EXCHANGES, isTradingDay, ymd } from './exchanges.js';
import { zonedParts } from '../utils/tz.js';

export const SLOT_KINDS = ['hour', 'week', 'monthDay', 'month'];
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MAX_TRADING_DAY = 23; // no month has more trading days

/** The market's time zone and calendar for an asset: { tz, mic } (mic null = no exchange calendar). */
export function marketOf(asset) {
  const mic = calendarFor(asset);
  if (mic && EXCHANGES[mic]) return { tz: EXCHANGES[mic].tz, mic };
  if (mic === 'FX') return { tz: 'America/New_York', mic: 'FX' };
  return { tz: 'UTC', mic: null, weekdaysOnly: asset?.type === 'cfd' };
}

/** Is this calendar date ('YYYY-MM-DD') a trading day for the market? Crypto: every day. */
function tradingDay(market, date) {
  if (market.mic && EXCHANGES[market.mic]) return isTradingDay(market.mic, date);
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (market.mic === 'FX' || market.weekdaysOnly) return wd !== 0 && wd !== 6;
  return true;
}

/** Trading day of the month (1 = the first) of a date, or null when the market is closed that day. */
export function tradingDayOfMonth(market, date) {
  if (!tradingDay(market, date)) return null;
  const [y, m, d] = date.split('-').map(Number);
  let n = 0;
  for (let day = 1; day <= d; day++) if (tradingDay(market, ymd(y, m, day))) n++;
  return n;
}

/**
 * The slot of time `t` for one kind, as a number:
 *   hour 0-23, week 0-167 (Monday 00:00 = 0), monthDay 1-23 (null on a closed day), month 1-12.
 */
export function slotOf(t, kind, market) {
  const p = zonedParts(t, market.tz);
  if (kind === 'hour') return p.hh;
  if (kind === 'month') return p.m;
  if (kind === 'week') {
    const wd = (new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() + 6) % 7; // Monday = 0
    return wd * 24 + p.hh;
  }
  if (kind === 'monthDay') return tradingDayOfMonth(market, ymd(p.y, p.m, p.d));
  throw new Error(`unknown slot kind ${kind}`);
}

/** The slots of one kind, in order. */
export function slotsOf(kind) {
  if (kind === 'hour') return Array.from({ length: 24 }, (_, i) => i);
  if (kind === 'week') return Array.from({ length: 168 }, (_, i) => i);
  if (kind === 'monthDay') return Array.from({ length: MAX_TRADING_DAY }, (_, i) => i + 1);
  if (kind === 'month') return Array.from({ length: 12 }, (_, i) => i + 1);
  throw new Error(`unknown slot kind ${kind}`);
}

/** A slot in plain words: "14:00", "Tuesday 14:00", "trading day 3", "March". */
export function slotLabel(kind, slot) {
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  if (kind === 'hour') return hh(slot);
  if (kind === 'week') return `${WEEKDAYS[Math.floor(slot / 24)]} ${hh(slot % 24)}`;
  if (kind === 'monthDay') return `trading day ${slot}`;
  if (kind === 'month') return MONTHS[slot - 1];
  return String(slot);
}

/** Is `slot` in the window from `start` (in) to `end` (out)? A window may wrap (22:00 to 02:00). */
export function inWindow(slot, start, end) {
  if (slot === null || slot === undefined) return false;
  return start <= end ? slot >= start && slot < end : slot >= start || slot < end;
}
