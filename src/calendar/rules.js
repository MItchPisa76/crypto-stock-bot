import { zonedParts } from '../utils/tz.js';
import { EXCHANGES, addDays, calendarFor, dayInfo, isTradingDay, localDate, sessionOf, weekday, ymd } from './exchanges.js';

/**
 * Calendar and event rules for NEW ENTRIES. They never touch exits or stops, and they only ever block a buy
 * or make it smaller: no rule can enlarge a position or loosen a risk limit.
 *
 * Every rule has a mode: 'off' (default), 'block' (no new entry) or 'scale' (buy `scale` x the normal size).
 * Rules (all off by default):
 *   weekdays      days: [0..6] (0 = Sunday) the rule acts on; zone: 'local' (TIMEZONE) or 'market'
 *   hours         from / to 'HH:MM' (to < from wraps past midnight), act: 'inside' | 'outside' the window; zone
 *   firstMinutes  exchange-traded assets: act on entries more than `minutes` after the session opens
 *   turnOfMonth   window = last `before` + first `after` trading days of the month; act: 'inside' | 'outside'
 *   preHoliday    the `days` trading days before a market holiday
 *   halfDays      early-close days (for example the day after Thanksgiving)
 *   macro         from `before` minutes before to `after` minutes after an economic event of `types`
 *   earnings      the `daysBefore` trading days before a company's earnings, and the day itself
 *   afterEvent    breakoutOnly: in the `hours` after a macro event or earnings, only the breakout strategy may buy
 *
 * Fail safe: when a rule needs data it does not have (an unknown year, no economic calendar for that date,
 * no earnings dates for that stock), it does nothing and says so in `notes`.
 */

export const MODES = ['off', 'block', 'scale'];
export const MACRO_TYPES = ['FOMC', 'ECB', 'CPI', 'NFP'];
export const DEFAULT_RULES = {
  weekdays: { mode: 'off', scale: 0.5, days: [6, 0], zone: 'local' },
  hours: { mode: 'off', scale: 0.5, from: '22:00', to: '07:00', act: 'inside', zone: 'local' },
  firstMinutes: { mode: 'off', scale: 0.5, minutes: 120 },
  turnOfMonth: { mode: 'off', scale: 0.5, before: 1, after: 3, act: 'outside' },
  preHoliday: { mode: 'off', scale: 0.5, days: 1 },
  halfDays: { mode: 'off', scale: 0.5 },
  macro: { mode: 'off', scale: 0.5, before: 60, after: 60, types: [...MACRO_TYPES] },
  earnings: { mode: 'off', scale: 0.5, daysBefore: 2 },
  afterEvent: { breakoutOnly: false, hours: 24 },
};
export const RULE_NAMES = Object.keys(DEFAULT_RULES);

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Check and complete a rules object (from settings, a file or the API). Throws a readable error. */
export function normalizeRules(input = {}) {
  if (input === null || typeof input !== 'object') throw new Error('Calendar rules must be an object');
  const out = {};
  for (const name of RULE_NAMES) {
    const r = { ...DEFAULT_RULES[name], ...(input[name] || {}) };
    if (name !== 'afterEvent') {
      if (!MODES.includes(r.mode)) throw new Error(`${name}: mode must be off, block or scale`);
      r.scale = Number(r.scale);
      if (!(r.scale > 0 && r.scale < 1)) throw new Error(`${name}: size must be between 1% and 99% of normal`);
    }
    if (r.zone !== undefined && !['local', 'market'].includes(r.zone)) throw new Error(`${name}: zone must be local or market`);
    if (r.act !== undefined && !['inside', 'outside'].includes(r.act)) throw new Error(`${name}: act must be inside or outside`);
    if (name === 'weekdays' && (!Array.isArray(r.days) || r.days.some(d => !Number.isInteger(d) || d < 0 || d > 6))) throw new Error('weekdays: days must be numbers 0 (Sunday) to 6');
    if (name === 'hours' && (!HHMM.test(r.from) || !HHMM.test(r.to) || r.from === r.to)) throw new Error('hours: from and to must be different HH:MM times');
    const int = (k, min, max) => { const v = Number(r[k]); if (!Number.isInteger(v) || v < min || v > max) throw new Error(`${name}: ${k} must be a whole number from ${min} to ${max}`); r[k] = v; };
    if (name === 'firstMinutes') int('minutes', 5, 600);
    if (name === 'turnOfMonth') { int('before', 0, 10); int('after', 0, 10); if (!r.before && !r.after) throw new Error('turnOfMonth: the window is empty'); }
    if (name === 'preHoliday') int('days', 1, 5);
    if (name === 'macro') { int('before', 0, 1440); int('after', 0, 1440); if (!Array.isArray(r.types) || r.types.some(t => !MACRO_TYPES.includes(t))) throw new Error(`macro: types must be some of ${MACRO_TYPES.join(', ')}`); }
    if (name === 'earnings') int('daysBefore', 0, 10);
    if (name === 'afterEvent') { r.breakoutOnly = !!r.breakoutOnly; int('hours', 1, 168); }
    out[name] = r;
  }
  return out;
}

export const anyRuleOn = (rules) => !!rules && (RULE_NAMES.some(n => n !== 'afterEvent' && rules[n]?.mode && rules[n].mode !== 'off') || !!rules.afterEvent?.breakoutOnly);

/** Rules for one asset: global rules, with the asset's own rules replacing whole rules where set. */
export function rulesFor(cal, id) {
  if (!cal) return normalizeRules({});
  return normalizeRules({ ...(cal.global || {}), ...((cal.assets || {})[id] || {}) });
}

// ---------- helpers ----------

const minutesOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const inWindow = (min, from, to) => { const a = minutesOf(from); const b = minutesOf(to); return a < b ? min >= a && min < b : min >= a || min < b; };
function clock(t, tz) { const p = zonedParts(t, tz); return { date: ymd(p.y, p.m, p.d), minutes: p.hh * 60 + p.mm }; }
const fmtMinutes = (m) => (m < 90 ? `${Math.round(m)} minutes` : `${Math.round(m / 60)} hours`);

/** The currencies whose economic events move an asset. */
export function currenciesOf(asset) {
  const s = new Set();
  if (asset.type === 'forex') for (const c of asset.symbol.split('/')) s.add(c);
  else if (asset.type === 'crypto') {
    s.add('USD'); // crypto follows US macro news whatever it is quoted in
    const q = asset.symbol.split('/')[1] || '';
    if (/^EUR/.test(q)) s.add('EUR');
  } else s.add(asset.currency || 'USD');
  return s;
}
/** Event types and their currency (the region they move). */
export const EVENT_CURRENCY = { FOMC: 'USD', CPI: 'USD', NFP: 'USD', ECB: 'EUR' };
const EVENT_LABEL = { FOMC: 'FOMC', CPI: 'US CPI', NFP: 'US jobs report', ECB: 'ECB decision' };

/** Position of a date in its month among the market's days: { index (1 = first), fromEnd (1 = last) }. */
function monthPosition(date, isDay) {
  const [y, m] = date.split('-').map(Number);
  const days = [];
  for (let d = 1; d <= 31; d++) { const s = ymd(y, m, d); if (s.slice(5, 7) !== date.slice(5, 7)) break; if (isDay(s)) days.push(s); }
  const i = days.indexOf(date);
  return i < 0 ? null : { index: i + 1, fromEnd: days.length - i };
}

// ---------- the check ----------

/**
 * Should a new entry go ahead at time `t`?
 * @param asset    { id, type, symbol, currency?, exchange? }
 * @param rules    normalized rules (rulesFor / normalizeRules)
 * @param events   { macro(from, to) -> [{ time, type, name, currency }], covers(t) -> bool,
 *                   earnings(symbol) -> { dates: [{ date, hour }], covered: [from, to] } | null }  (src/events)
 * @param tz       the user's time zone (config.timezone)
 * @param strategy name of the strategy that wants to buy
 * @returns { allow, scale, reasons: [{ rule, mode, text }], notes: [text] }
 */
export function checkEntry({ asset, t, rules, events = null, tz = 'UTC', strategy = null }) {
  const out = { allow: true, scale: 1, reasons: [], notes: [] };
  if (!anyRuleOn(rules)) return out;
  const mic = calendarFor(asset);
  const hasCal = !!EXCHANGES[mic];
  const marketTz = hasCal ? EXCHANGES[mic].tz : mic === 'FX' ? 'America/New_York' : 'UTC';
  const act = (rule, text) => {
    const r = rules[rule];
    out.reasons.push({ rule, mode: r.mode, text });
    if (r.mode === 'block') out.allow = false;
    else if (r.mode === 'scale') out.scale = Math.min(out.scale, r.scale);
  };
  const on = (n) => rules[n] && rules[n].mode !== 'off';
  const mDate = hasCal ? localDate(mic, t) : clock(t, marketTz).date;
  const isDay = hasCal ? (s) => isTradingDay(mic, s) : asset.type === 'forex' ? (s) => weekday(s) !== 6 && weekday(s) !== 0 : () => true;

  if (on('weekdays')) {
    const z = rules.weekdays.zone === 'market' ? marketTz : tz;
    const wd = weekday(clock(t, z).date);
    if (rules.weekdays.days.includes(wd)) act('weekdays', `${DAY_NAMES[wd]}${rules.weekdays.zone === 'market' ? ' (market time)' : ''}`);
  }

  if (on('hours')) {
    const r = rules.hours;
    const z = r.zone === 'market' ? marketTz : tz;
    const inside = inWindow(clock(t, z).minutes, r.from, r.to);
    if (inside === (r.act === 'inside')) act('hours', r.act === 'inside' ? `between ${r.from} and ${r.to}${r.zone === 'market' ? ' market time' : ''}` : `outside ${r.from} to ${r.to}${r.zone === 'market' ? ' market time' : ''}`);
  }

  if (on('firstMinutes')) {
    if (!hasCal) out.notes.push('First minutes after the open: no exchange session for this asset, rule not applied');
    else {
      const s = sessionOf(mic, mDate);
      if (s && t >= s.open && t - s.open > rules.firstMinutes.minutes * 60_000) act('firstMinutes', `more than ${fmtMinutes(rules.firstMinutes.minutes)} after the ${EXCHANGES[mic].name} open`);
    }
  }

  if (on('turnOfMonth')) {
    const r = rules.turnOfMonth;
    const pos = monthPosition(mDate, isDay);
    if (hasCal && dayInfo(mic, mDate).status === 'unknown') out.notes.push('Turn of the month: this year is outside the holiday calendar, rule not applied');
    else if (pos) {
      const inside = pos.fromEnd <= r.before || pos.index <= r.after;
      if (inside === (r.act === 'inside')) act('turnOfMonth', inside ? `turn of the month (${pos.fromEnd <= r.before ? `${pos.fromEnd === 1 ? 'last day' : `${pos.fromEnd} days before the end`}` : `day ${pos.index}`})` : 'not the turn of the month');
    }
  }

  if (on('preHoliday') || on('halfDays')) {
    if (!hasCal) out.notes.push(`${asset.type === 'crypto' ? 'Crypto has no holidays' : 'No holiday calendar for this asset'}: holiday rules not applied`);
    else {
      const today = dayInfo(mic, mDate);
      if (today.status === 'unknown') out.notes.push('Holiday rules: this year is outside the holiday calendar, not applied');
      else {
        if (!today.verified) out.notes.push(`${EXCHANGES[mic].name} dates after ${EXCHANGES[mic].verifiedTo} come from the rules, not yet checked against the exchange`);
        if (on('halfDays') && today.status === 'early') act('halfDays', `${today.name}: ${EXCHANGES[mic].name} closes at ${today.close}`);
        if (on('preHoliday')) {
          let seen = 0;
          for (let d = addDays(mDate, 1), guard = 0; seen < rules.preHoliday.days && guard < 15; d = addDays(d, 1), guard++) {
            const info = dayInfo(mic, d);
            if (info.status === 'holiday') { act('preHoliday', `${info.name} ${seen === 0 ? 'is the next trading day off' : `in ${seen + 1} trading days`}`); break; }
            if (info.status === 'open' || info.status === 'early') seen++;
          }
        }
      }
    }
  }

  // events
  const wantsMacro = on('macro') || rules.afterEvent?.breakoutOnly;
  let lastEvent = null; // the most recent relevant event before t (for afterEvent)
  if (wantsMacro) {
    if (!events?.covers?.(t)) out.notes.push('No economic calendar loaded for this date: event rules not applied');
    else {
      const cur = currenciesOf(asset);
      const r = rules.macro;
      const look = Math.max(r.before, r.after, (rules.afterEvent?.hours || 0) * 60) * 60_000;
      for (const ev of events.macro(t - look, t + look)) {
        if (!cur.has(ev.currency || EVENT_CURRENCY[ev.type])) continue;
        if (!r.types.includes(ev.type)) continue;
        const dt = (ev.time - t) / 60_000; // minutes until the event (negative: after it)
        if (ev.time <= t && (!lastEvent || ev.time > lastEvent.time)) lastEvent = ev;
        if (on('macro') && dt <= r.before && -dt <= r.after) {
          const label = ev.name || EVENT_LABEL[ev.type] || ev.type;
          act('macro', dt >= 0 ? `${label} in ${fmtMinutes(dt)}` : `${label} ${fmtMinutes(-dt)} ago`);
          break;
        }
      }
    }
  }

  if (on('earnings') || (rules.afterEvent?.breakoutOnly && asset.type === 'stock')) {
    if (asset.type !== 'stock') { if (on('earnings')) out.notes.push('Earnings rule: only for stocks'); }
    else {
      const e = events?.earnings?.(asset.symbol);
      if (!e || !e.covered || mDate < e.covered[0] || mDate > e.covered[1]) out.notes.push(`No earnings dates loaded for ${asset.symbol} on this date: earnings rule not applied`);
      else {
        for (const x of e.dates) {
          if (on('earnings')) {
            const before = [];
            for (let d = x.date, i = 0; before.length < rules.earnings.daysBefore && i < 20; i++) { d = addDays(d, -1); if (isDay(d)) before.push(d); }
            if (mDate === x.date || before.includes(mDate)) { act('earnings', mDate === x.date ? `earnings today${x.hour === 'amc' ? ' after the close' : x.hour === 'bmo' ? ' before the open' : ''}` : `earnings on ${x.date}`); break; }
          }
          // earnings count as an event for "only breakout after"
          const at = sessionOf(mic, x.date);
          const evTime = at ? (x.hour === 'amc' ? at.close : at.open) : Date.parse(`${x.date}T12:00:00Z`);
          if (evTime <= t && (!lastEvent || evTime > lastEvent.time)) lastEvent = { time: evTime, name: `${asset.symbol} earnings` };
        }
      }
    }
  }

  if (rules.afterEvent?.breakoutOnly && lastEvent && t - lastEvent.time <= rules.afterEvent.hours * 3_600_000 && strategy && strategy !== 'breakout') {
    out.allow = false;
    out.reasons.push({ rule: 'afterEvent', mode: 'block', text: `only breakout entries in the ${rules.afterEvent.hours} hours after ${lastEvent.name || EVENT_LABEL[lastEvent.type] || lastEvent.type}` });
  }
  return out;
}

/** "blocked: FOMC in 40 minutes" / "size 50%: Saturday" / null. */
export function describeCheck(c) {
  if (!c || (!c.reasons.length)) return null;
  const texts = c.reasons.map(r => r.text).join('; ');
  if (!c.allow) return `blocked: ${c.reasons.filter(r => r.mode === 'block').map(r => r.text).join('; ')}`;
  return `size ${Math.round(c.scale * 100)}%: ${texts}`;
}
