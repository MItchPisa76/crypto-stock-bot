import { zonedParts, zonedToUtc } from '../utils/tz.js';

/**
 * Exchange holiday calendars: NYSE / Nasdaq (XNYS), Borsa Italiana (XMIL) and Xetra (XETR).
 *
 * Source: the rules are transcribed from the maintained Python library exchange_calendars v4.13.4
 * (Apache-2.0, https://github.com/gerrymanoim/exchange_calendars): exchange_calendar_xnys.py, us_holidays.py,
 * exchange_calendar_xmil.py, exchange_calendar_xetr.py, common_holidays.py. They are checked in
 * test/calendar.test.js against that library's own answer files (tests/resources/xnys.csv, xmil.csv, xetr.csv:
 * every real session with its open and close), from 2000 to the end of each file (`verifiedTo`).
 *
 * Later dates come from the same rules and are marked `verified: false`: rules cannot know a future one-off
 * closure (a national day of mourning) or a rule change. How it stays correct: the dashboard and the reports
 * say when a date is past `verifiedTo`; `npm run calendars:check` compares the rules with the newest answer
 * files of exchange_calendars (and with Alpaca's calendar when Alpaca keys are set), and new one-off closures
 * are added to ADHOC below. Years outside MIN_YEAR..MAX_YEAR are unknown: the filters then do nothing.
 */

export const MIN_YEAR = 2000;
export const MAX_YEAR = 2035;

export const EXCHANGES = {
  XNYS: { mic: 'XNYS', name: 'NYSE / Nasdaq', tz: 'America/New_York', open: '09:30', close: '16:00', earlyClose: '13:00', verifiedTo: '2023-01-13' },
  XMIL: { mic: 'XMIL', name: 'Borsa Italiana', tz: 'Europe/Rome', open: '09:00', close: '17:30', earlyClose: null, verifiedTo: '2019-09-27' },
  XETR: { mic: 'XETR', name: 'Xetra', tz: 'Europe/Berlin', open: '09:00', close: '17:30', earlyClose: '14:00', verifiedTo: '2023-06-06' },
};

// one-off closures and early closes (from the library's ad hoc lists, 2000 on)
const ADHOC = {
  XNYS: {
    closed: {
      '2001-09-11': 'September 11 closing', '2001-09-12': 'September 11 closing', '2001-09-13': 'September 11 closing', '2001-09-14': 'September 11 closing',
      '2004-06-11': 'National day of mourning (Ronald Reagan)', '2007-01-02': 'National day of mourning (Gerald Ford)',
      '2012-10-29': 'Hurricane Sandy', '2012-10-30': 'Hurricane Sandy',
      '2018-12-05': 'National day of mourning (George H. W. Bush)', '2025-01-09': 'National day of mourning (Jimmy Carter)',
    },
    early: { '2003-12-26': 'Day after Christmas' },
  },
  XMIL: { closed: {}, early: {} },
  XETR: { closed: { '2007-05-28': 'Whit Monday', '2017-10-31': 'Reformation Day (500th anniversary)' }, early: {} },
};

// ---------- dates as 'YYYY-MM-DD' (calendar days, no time zone) ----------

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return { y, m, d }; };
export const weekday = (s) => { const { y, m, d } = parse(s); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }; // 0 = Sunday
export const addDays = (s, n) => { const { y, m, d } = parse(s); return ymd(y, m, d + n); };
const isWeekend = (s) => { const w = weekday(s); return w === 0 || w === 6; };

/** Easter Sunday (Gregorian; anonymous algorithm, as in dateutil.easter used by pandas). */
export function easter(y) {
  const a = y % 19; const b = Math.floor(y / 100); const c = y % 100;
  const d = Math.floor(b / 4); const e = b % 4; const f = Math.floor((b + 8) / 25); const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30; const i = Math.floor(c / 4); const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7; const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}
/** n-th weekday (0 = Sunday) of a month; n = -1 for the last one. */
function nthWeekday(y, month, wd, n) {
  if (n > 0) { const first = ymd(y, month, 1); return addDays(first, ((wd - weekday(first) + 7) % 7) + (n - 1) * 7); }
  const lastDay = ymd(y, month + 1, 0);
  return addDays(lastDay, -((weekday(lastDay) - wd + 7) % 7));
}
// pandas observances
const sundayToMonday = (s) => (weekday(s) === 0 ? addDays(s, 1) : s);
const nearestWorkday = (s) => (weekday(s) === 6 ? addDays(s, -1) : weekday(s) === 0 ? addDays(s, 1) : s);
const previousWorkday = (s) => { let t = addDays(s, -1); while (isWeekend(t)) t = addDays(t, -1); return t; };

/** { closed: { date: name }, early: { date: { close, name } } } for one exchange and year (weekend dates dropped). */
export function yearCalendar(mic, y) {
  const closed = {};
  const early = {};
  const add = (s, name) => { if (s && !isWeekend(s) && s.startsWith(String(y))) closed[s] ||= name; };
  const ez = easter(y);
  if (mic === 'XNYS') {
    add(sundayToMonday(ymd(y, 1, 1)), "New Year's Day");
    add(nthWeekday(y, 1, 1, 3), 'Martin Luther King Jr. Day');
    add(nthWeekday(y, 2, 1, 3), "Presidents' Day");
    add(addDays(ez, -2), 'Good Friday');
    add(nthWeekday(y, 5, 1, -1), 'Memorial Day');
    if (y >= 2022) add(nearestWorkday(ymd(y, 6, 19)), 'Juneteenth');
    add(nearestWorkday(ymd(y, 7, 4)), 'Independence Day');
    add(nthWeekday(y, 9, 1, 1), 'Labor Day');
    add(nthWeekday(y, 11, 4, 4), 'Thanksgiving Day');
    add(nearestWorkday(ymd(y, 12, 25)), 'Christmas Day');
    const e = (s, name, wds) => { if (wds.includes(weekday(s))) early[s] = { close: '13:00', name }; };
    e(ymd(y, 7, 3), 'Day before Independence Day', y >= 2013 ? [1, 2, 3, 4] : [1, 2, 4]);
    if (y < 2013) e(ymd(y, 7, 5), 'Day after Independence Day', [5]);
    e(addDays(nthWeekday(y, 11, 4, 4), 1), 'Day after Thanksgiving', [5]);
    e(ymd(y, 12, 24), 'Christmas Eve', [1, 2, 3, 4]);
  } else if (mic === 'XMIL') {
    add(ymd(y, 1, 1), "New Year's Day");
    add(addDays(ez, -2), 'Good Friday');
    add(addDays(ez, 1), 'Easter Monday');
    add(ymd(y, 5, 1), 'Labour Day');
    add(ymd(y, 8, 15), 'Ferragosto');
    add(ymd(y, 12, 24), 'Christmas Eve');
    add(ymd(y, 12, 25), 'Christmas Day');
    add(ymd(y, 12, 26), 'Boxing Day (Santo Stefano)');
    add(ymd(y, 12, 31), "New Year's Eve");
  } else if (mic === 'XETR') {
    add(ymd(y, 1, 1), "New Year's Day");
    add(addDays(ez, -2), 'Good Friday');
    add(addDays(ez, 1), 'Easter Monday');
    add(ymd(y, 5, 1), 'Labour Day');
    if (y >= 2015 && y <= 2021) add(addDays(ez, 50), 'Whit Monday');
    if (y >= 2014 && y <= 2021) add(ymd(y, 10, 3), 'Day of German Unity');
    add(ymd(y, 12, 24), 'Christmas Eve');
    add(ymd(y, 12, 25), 'Christmas Day');
    add(ymd(y, 12, 26), 'Boxing Day');
    add(ymd(y, 12, 31), "New Year's Eve");
    if (y >= 2010) { const s = previousWorkday(ymd(y, 12, 31)); early[s] = { close: '14:00', name: 'Last trading day of the year' }; }
  } else {
    throw new Error(`Unknown exchange ${mic}`);
  }
  for (const [s, name] of Object.entries(ADHOC[mic].closed)) if (s.startsWith(String(y))) add(s, name);
  for (const [s, name] of Object.entries(ADHOC[mic].early)) if (s.startsWith(String(y))) early[s] = { close: EXCHANGES[mic].earlyClose, name };
  for (const s of Object.keys(early)) if (closed[s] || isWeekend(s)) delete early[s]; // a holiday beats an early close
  return { closed, early };
}

const cache = new Map();
function cal(mic, y) {
  const k = `${mic}:${y}`;
  if (!cache.has(k)) cache.set(k, yearCalendar(mic, y));
  return cache.get(k);
}

/**
 * One calendar day on an exchange:
 *   { date, status: 'open' | 'early' | 'holiday' | 'weekend' | 'unknown', name, open, close (local 'HH:MM'), verified }
 */
export function dayInfo(mic, date) {
  const ex = EXCHANGES[mic];
  const y = Number(date.slice(0, 4));
  const base = { date, mic, name: null, open: null, close: null, verified: date <= ex.verifiedTo };
  if (y < MIN_YEAR || y > MAX_YEAR) return { ...base, status: 'unknown', verified: false };
  if (isWeekend(date)) return { ...base, status: 'weekend' };
  const c = cal(mic, y);
  if (c.closed[date]) return { ...base, status: 'holiday', name: c.closed[date] };
  if (c.early[date]) return { ...base, status: 'early', name: c.early[date].name, open: ex.open, close: c.early[date].close };
  return { ...base, status: 'open', open: ex.open, close: ex.close };
}

export const isTradingDay = (mic, date) => ['open', 'early'].includes(dayInfo(mic, date).status);

/** The exchange's local date of a timestamp. */
export function localDate(mic, t) { const p = zonedParts(t, EXCHANGES[mic].tz); return ymd(p.y, p.m, p.d); }

/** Session of the local day of `t`: { open, close } as timestamps, or null when the market is shut that day. */
export function sessionOf(mic, date) {
  const info = dayInfo(mic, date);
  if (info.status !== 'open' && info.status !== 'early') return null;
  const { y, m, d } = parse(date);
  const [oh, om] = info.open.split(':').map(Number);
  const [ch, cm] = info.close.split(':').map(Number);
  const tz = EXCHANGES[mic].tz;
  return { open: zonedToUtc(y, m, d, oh, om, tz), close: zonedToUtc(y, m, d, ch, cm, tz), early: info.status === 'early', name: info.name };
}

/** Is the market open at `t`, and what comes next. */
export function marketState(mic, t = Date.now()) {
  const today = localDate(mic, t);
  const s = sessionOf(mic, today);
  if (s && t >= s.open && t < s.close) return { open: true, closesAt: s.close, early: s.early, sessionOpen: s.open };
  for (let i = s && t < s.open ? 0 : 1; i < 15; i++) {
    const n = sessionOf(mic, addDays(today, i));
    if (n) return { open: false, opensAt: n.open };
  }
  return { open: false, opensAt: null };
}

/** The next holidays / early closes from `date` on (at most `limit`, within `days`). */
export function upcoming(mic, date, { limit = 3, days = 120 } = {}) {
  const out = [];
  for (let i = 0; i <= days && out.length < limit; i++) {
    const info = dayInfo(mic, addDays(date, i));
    if (info.status === 'holiday' || info.status === 'early') out.push(info);
    if (info.status === 'unknown') break;
  }
  return out;
}

/** Trading days of the exchange from `date` (exclusive) going `step` (+1 / -1) until `n` are found. */
export function tradingDaysAway(mic, date, n, step) {
  const out = [];
  let d = date;
  for (let guard = 0; out.length < n && guard < n * 4 + 20; guard++) {
    d = addDays(d, step);
    if (isTradingDay(mic, d)) out.push(d);
  }
  return out;
}

/** Which exchange calendar an asset follows (null: no holidays, e.g. crypto; 'FX' for currency pairs). */
export function calendarFor(asset) {
  if (!asset) return null;
  if (asset.type === 'crypto') return null;
  if (asset.type === 'forex') return 'FX';
  if (asset.type === 'cfd') return asset.market === 'forex' ? 'FX' : null; // CFD indices and commodities: no holiday rules here
  const ex = String(asset.exchange || '').toUpperCase();
  if (/^(XMIL|MIL|BIT|BVME|MTA|MI)$/.test(ex) || /MILAN|ITALIA/.test(ex)) return 'XMIL';
  if (/^(XETR|XETRA|IBIS|ETR|DE|GER|FWB|XFRA|FRA)$/.test(ex) || /XETRA|FRANKFURT/.test(ex)) return 'XETR';
  if (asset.currency && asset.currency !== 'USD' && !ex) return null; // an exchange we have no calendar for
  if (asset.currency && asset.currency !== 'USD') return null;
  return 'XNYS';
}
