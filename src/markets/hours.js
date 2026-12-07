import { zonedParts, zonedToUtc } from '../utils/tz.js';

/**
 * When a market is open, for the add dialog: { always, open, nextOpen, nextClose, hours, tz, holidays }.
 *   always    crypto: open all the time
 *   hours     plain-language regular hours ("Monday to Friday, 9:30 to 16:00 New York time")
 *   holidays  true when the times come from the broker's calendar (holidays included)
 */
const NY = 'America/New_York';

// the calendar day `i` days after `now`'s New York date, and its weekday (0 = Sunday)
function nyDay(now, i) {
  const p = zonedParts(now, NY);
  const day = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
  return { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate(), wd: day.getUTCDay() };
}

export const CRYPTO_HOURS = { always: true, open: true, nextOpen: null, nextClose: null, hours: 'Open 24/7, every day', tz: null, holidays: true };

/** US stocks, regular session 9:30 to 16:00 New York time on weekdays (holidays not known here). */
export function stockHours(now = Date.now()) {
  const out = { always: false, open: false, nextOpen: null, nextClose: null, hours: 'Monday to Friday, 9:30 to 16:00 New York time (regular session)', tz: NY, holidays: false };
  for (let i = 0; i < 8; i++) {
    const { y, m, d, wd } = nyDay(now, i);
    if (wd === 0 || wd === 6) continue;
    const open = zonedToUtc(y, m, d, 9, 30, NY);
    const close = zonedToUtc(y, m, d, 16, 0, NY);
    if (now >= open && now < close) return { ...out, open: true, nextClose: close };
    if (open > now) return { ...out, nextOpen: open };
  }
  return out;
}

/** Forex: from Sunday 17:00 to Friday 17:00 New York time. */
export function forexHours(now = Date.now()) {
  const out = { always: false, open: false, nextOpen: null, nextClose: null, hours: 'Sunday 17:00 to Friday 17:00 New York time, around the clock', tz: NY, holidays: false };
  for (let i = 0; i < 8; i++) {
    const { y, m, d, wd } = nyDay(now, i);
    const at17 = zonedToUtc(y, m, d, 17, 0, NY);
    if (wd === 5 && at17 > now) return { ...out, open: true, nextClose: at17 }; // a Friday close comes first: open now
    if (wd === 0 && at17 > now) return { ...out, nextOpen: at17 };
  }
  return out;
}

/** Alpaca's clock (holidays included) when it answers, else the regular hours. */
export async function alpacaHours(getClock, now = Date.now()) {
  const base = stockHours(now);
  if (!getClock) return base;
  try {
    const c = await getClock();
    const t = (v) => { const n = Date.parse(v); return Number.isFinite(n) ? n : null; };
    return { ...base, open: !!c.isOpen, nextOpen: c.isOpen ? null : t(c.nextOpen), nextClose: c.isOpen ? t(c.nextClose) : null, holidays: true };
  } catch {
    return base;
  }
}

