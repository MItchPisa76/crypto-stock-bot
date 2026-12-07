import fs from 'fs';
import path from 'path';
import logger from '../logger.js';
import { fetchWithTimeout, toText } from '../brokers/util.js';
import { MACRO_TYPES, EVENT_CURRENCY } from '../calendar/rules.js';

/**
 * Economic and earnings events for the calendar rules.
 *
 * Where events come from:
 *  - CSV files you provide (data/events/*.csv, or --events <file> in backtests) with the columns
 *      time,type,name,currency,impact,symbol
 *    time: ISO 8601 with a time zone (2026-12-16T14:00:00-05:00 or ...Z); for earnings a date (2026-10-29) is enough
 *    type: FOMC | ECB | CPI | NFP | EARNINGS; symbol: the ticker for EARNINGS; hour (optional): bmo | amc | dmh
 *    A line "# covers 2024-01-01 2026-12-31 macro" (or "earnings AAPL") states the period the file is complete for.
 *    Without it the covered period is from the first to the last event of that kind.
 *  - iCalendar files (.ics) from the same folder: each VEVENT's DTSTART and SUMMARY; the type is read from the summary.
 *  - Finnhub earnings calendar (optional, FINNHUB_API_KEY): GET https://finnhub.io/api/v1/calendar/earnings
 *    ?from=YYYY-MM-DD&to=YYYY-MM-DD&symbol=X&token=KEY -> { earningsCalendar: [{ symbol, date, hour, ... }] }
 *    (path and fields from Finnhub's own published client, npm "finnhub" 2.0.16 src/index.js and 1.2.19
 *    dist/model/EarningRelease.js; hour = bmo before the open, amc after the close, dmh during market hours).
 *
 * Fail safe: a period no source covers is "unknown", and the rules then do nothing for it (they never trade
 * differently because a calendar is missing). Loading problems are listed in `problems`.
 */

const DAY = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseTime(v) {
  const s = String(v || '').trim();
  if (ISO_DATE.test(s)) return { time: Date.parse(`${s}T00:00:00Z`), date: s, dateOnly: true };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(s)) return null; // a time zone is required
  const t = Date.parse(s);
  return Number.isFinite(t) ? { time: t, date: s.slice(0, 10), dateOnly: false } : null;
}

const splitCsv = (line) => {
  const out = []; let cur = ''; let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
};

/** CSV text -> { macro: [...], earnings: { SYMBOL: [...] }, covers: [...], problems: [...] } */
export function parseEventsCsv(text, source = 'csv') {
  const out = { macro: [], earnings: {}, covers: [], problems: [] };
  const lines = String(text).split(/\r?\n/);
  let header = null;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const cov = /^#\s*covers\s+(\d{4}-\d{2}-\d{2})\s+(\d{4}-\d{2}-\d{2})\s+(macro|earnings)(?:\s+([A-Za-z0-9.]{1,12}))?/i.exec(line);
    if (cov) { out.covers.push({ from: cov[1], to: cov[2], kind: cov[3].toLowerCase(), symbol: cov[4]?.toUpperCase() || null, source }); return; }
    if (line.startsWith('#')) return;
    const cells = splitCsv(line);
    if (!header) { header = cells.map(c => c.toLowerCase()); if (!header.includes('time') || !header.includes('type')) { out.problems.push(`${source}: the first line must name the columns (time,type,...)`); header = []; } return; }
    if (!header.length) return;
    const row = Object.fromEntries(header.map((h, j) => [h, cells[j] ?? '']));
    const tm = parseTime(row.time);
    const type = String(row.type || '').toUpperCase();
    if (!tm) { out.problems.push(`${source} line ${i + 1}: time "${toText(row.time, 40)}" needs a date and a time zone (2026-12-16T14:00:00-05:00)`); return; }
    if (type === 'EARNINGS') {
      const sym = String(row.symbol || '').toUpperCase();
      if (!/^[A-Z][A-Z0-9.]{0,11}$/.test(sym)) { out.problems.push(`${source} line ${i + 1}: earnings need a symbol`); return; }
      const hour = ['bmo', 'amc', 'dmh'].includes(row.hour) ? row.hour : null;
      (out.earnings[sym] ||= []).push({ date: tm.date, hour, source });
      return;
    }
    if (!MACRO_TYPES.includes(type)) { out.problems.push(`${source} line ${i + 1}: type must be ${[...MACRO_TYPES, 'EARNINGS'].join(', ')}`); return; }
    if (tm.dateOnly) { out.problems.push(`${source} line ${i + 1}: ${type} needs a time of day, not only a date`); return; }
    const currency = /^[A-Z]{3}$/.test(row.currency || '') ? row.currency : EVENT_CURRENCY[type];
    out.macro.push({ time: tm.time, type, name: toText(row.name, 60) || null, currency, impact: toText(row.impact, 10) || 'high', source });
  });
  return out;
}

/** Minimal iCalendar reader: VEVENT DTSTART (UTC "Z", TZID=Area/City, or a date) and SUMMARY. */
export function parseIcs(text, source = 'ics') {
  const out = { macro: [], earnings: {}, covers: [], problems: [] };
  const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/); // unfold continuation lines
  let ev = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') ev = {};
    else if (line === 'END:VEVENT' && ev) {
      const type = classify(ev.summary || '');
      if (type && ev.time) out.macro.push({ time: ev.time, type, name: toText(ev.summary, 60), currency: EVENT_CURRENCY[type], impact: 'high', source });
      ev = null;
    } else if (ev) {
      const m = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/.exec(line);
      if (!m) continue;
      if (m[1] === 'SUMMARY') ev.summary = m[3].replace(/\\,/g, ',');
      if (m[1] === 'DTSTART') ev.time = icsTime(m[3], /TZID=([^;:]+)/.exec(m[2])?.[1]);
    }
  }
  return out;
}
function icsTime(v, tzid) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(v);
  if (!m || !m[4]) return null; // all-day: no time of day, not usable for minute windows
  const [, y, mo, d, h, mi, s, z] = m;
  if (z) return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  if (!tzid) return null; // floating time: zone unknown
  try {
    // wall time in tzid -> UTC (two passes, DST-safe)
    const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
    const off = (ts) => { const p = new Intl.DateTimeFormat('en-US', { timeZone: tzid, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts)).reduce((a, x) => ({ ...a, [x.type]: Number(x.value) }), {}); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ts; };
    let t = wall - off(wall);
    t = wall - off(t);
    return t;
  } catch { return null; }
}
/** Event type from a title ("FOMC Meeting", "Consumer Price Index", "Employment Situation", "ECB monetary policy"). */
export function classify(summary) {
  const s = summary.toLowerCase();
  if (/\bfomc\b|federal open market/.test(s)) return 'FOMC';
  if (/\becb\b|governing council|european central bank/.test(s) && /monetary|policy|decision|rate/.test(s)) return 'ECB';
  if (/consumer price index|\bcpi\b/.test(s)) return 'CPI';
  if (/employment situation|nonfarm|non-farm|\bnfp\b/.test(s)) return 'NFP';
  return null;
}

/**
 * All events in memory, with what each source covers.
 * covers(t): an economic calendar is loaded for t; earnings(symbol): { dates, covered: [from, to] } | null.
 */
export class EventStore {
  constructor() {
    this.macroList = [];
    this.earningsMap = {};
    this.coverMacro = []; // [from, to] dates
    this.coverEarnings = {}; // symbol -> [from, to]
    this.problems = [];
    this.sources = [];
  }

  add(parsed) {
    this.macroList.push(...parsed.macro);
    this.macroList.sort((a, b) => a.time - b.time);
    for (const [sym, list] of Object.entries(parsed.earnings)) {
      this.earningsMap[sym] = [...(this.earningsMap[sym] || []), ...list].sort((a, b) => (a.date < b.date ? -1 : 1));
    }
    this.problems.push(...parsed.problems);
    const stated = parsed.covers;
    if (stated.some(c => c.kind === 'macro')) for (const c of stated.filter(x => x.kind === 'macro')) this.coverMacro.push([c.from, c.to]);
    else if (parsed.macro.length) {
      const d = parsed.macro.map(e => new Date(e.time).toISOString().slice(0, 10)).sort();
      this.coverMacro.push([d[0], d[d.length - 1]]);
    }
    for (const sym of Object.keys(parsed.earnings)) {
      const c = stated.find(x => x.kind === 'earnings' && x.symbol === sym);
      const dates = this.earningsMap[sym].map(x => x.date);
      this.setEarningsCover(sym, c ? [c.from, c.to] : [dates[0], dates[dates.length - 1]]);
    }
    return this;
  }

  setEarningsCover(sym, range) {
    const old = this.coverEarnings[sym];
    this.coverEarnings[sym] = old ? [old[0] < range[0] ? old[0] : range[0], old[1] > range[1] ? old[1] : range[1]] : range;
  }

  covers(t) {
    const d = new Date(t).toISOString().slice(0, 10);
    return this.coverMacro.some(([a, b]) => d >= a && d <= b);
  }

  macro(from, to) { return this.macroList.filter(e => e.time >= from && e.time <= to); }

  earnings(symbol) {
    const sym = String(symbol).toUpperCase().split('@')[0];
    const covered = this.coverEarnings[sym];
    if (!covered) return null;
    return { dates: this.earningsMap[sym] || [], covered };
  }

  /** Next events from `t` (for the Today strip). */
  next(t, { limit = 5, days = 14 } = {}) {
    return this.macroList.filter(e => e.time >= t && e.time <= t + days * DAY).slice(0, limit);
  }

  /** Plain data (to send to a worker thread) and back. */
  toJSON() {
    return { macroList: this.macroList, earningsMap: this.earningsMap, coverMacro: this.coverMacro, coverEarnings: this.coverEarnings, problems: this.problems, sources: this.sources };
  }

  static fromJSON(o) {
    const s = new EventStore();
    if (o) Object.assign(s, JSON.parse(JSON.stringify(o)));
    return s;
  }

  summary() {
    return {
      macro: this.macroList.length,
      macroCovers: this.coverMacro.map(([a, b]) => ({ from: a, to: b })),
      earnings: Object.fromEntries(Object.entries(this.coverEarnings).map(([s, [a, b]]) => [s, { from: a, to: b, count: (this.earningsMap[s] || []).length }])),
      problems: this.problems.slice(-20),
      sources: this.sources,
    };
  }
}

/** Load every .csv / .ics file of a folder. Missing folder: an empty store (and a note). */
export function loadEventFolder(dir) {
  const store = new EventStore();
  if (!dir || !fs.existsSync(dir)) { store.problems.push(`No event files in ${dir}: event rules do nothing until you add some`); return store; }
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    try {
      if (/\.csv$/i.test(f)) store.add(parseEventsCsv(fs.readFileSync(p, 'utf8'), f));
      else if (/\.ics$/i.test(f)) store.add(parseIcs(fs.readFileSync(p, 'utf8'), f));
      else continue;
      store.sources.push(f);
    } catch (err) {
      store.problems.push(`${f}: ${err.message}`);
    }
  }
  return store;
}

export function loadEventFile(file) {
  const store = new EventStore();
  const text = fs.readFileSync(file, 'utf8');
  store.add(/\.ics$/i.test(file) ? parseIcs(text, path.basename(file)) : parseEventsCsv(text, path.basename(file)));
  store.sources.push(path.basename(file));
  return store;
}

/**
 * Finnhub earnings dates for some stocks (US tickers), one request per stock, at most one every 2 s.
 * Errors are reported, never thrown: the earnings rule then does nothing for that stock.
 */
export async function fetchFinnhubEarnings(store, symbols, { apiKey, from, to, fetchFn = (...a) => fetch(...a), wait = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
  if (!apiKey) { store.problems.push('Earnings dates: FINNHUB_API_KEY is not set, so no earnings dates are loaded'); return store; }
  for (const [i, sym] of symbols.entries()) {
    if (i) await wait(2000);
    const q = new URLSearchParams({ from, to, symbol: sym, token: apiKey });
    try {
      const res = await fetchWithTimeout(fetchFn, `https://finnhub.io/api/v1/calendar/earnings?${q}`, {}, 15_000);
      if (res.status === 401 || res.status === 403) throw new Error(`Finnhub refused the request (HTTP ${res.status}): check the key, or this data is not on your plan`);
      if (res.status === 429) throw new Error('Finnhub rate limit reached: try again later');
      if (!res.ok) throw new Error(`Finnhub HTTP ${res.status}`);
      const body = await res.json();
      const list = Array.isArray(body?.earningsCalendar) ? body.earningsCalendar : null;
      if (!list) throw new Error('Finnhub sent an unexpected answer');
      const dates = list.filter(x => String(x?.symbol || '').toUpperCase() === sym && ISO_DATE.test(String(x?.date))).map(x => ({ date: x.date, hour: ['bmo', 'amc', 'dmh'].includes(x.hour) ? x.hour : null, source: 'finnhub' }));
      store.earningsMap[sym] = [...(store.earningsMap[sym] || []).filter(e => e.source !== 'finnhub'), ...dates].sort((a, b) => (a.date < b.date ? -1 : 1));
      store.setEarningsCover(sym, [from, to]);
    } catch (err) {
      store.problems.push(`Earnings dates for ${sym}: ${err.message}`);
      logger.warn(`[EVENTS] ${sym}: ${err.message}`);
    }
  }
  return store;
}
