import { EXCHANGES, calendarFor, marketState, upcoming, localDate, sessionOf } from './exchanges.js';
import { currenciesOf, EVENT_CURRENCY } from './rules.js';

const DAY = 86_400_000;
const ORDER = ['XMIL', 'XETR', 'XNYS'];
const LABEL = { FOMC: 'FOMC', CPI: 'US CPI', NFP: 'US jobs report', ECB: 'ECB decision' };

/**
 * The dashboard's "Today" strip: is each market open, its next holiday or half day, and the next
 * important events for the watched assets. Borsa Italiana and Xetra are always listed (home markets);
 * NYSE / Nasdaq when a US stock is watched.
 */
export function todayStrip({ assets = [], store = null, now = Date.now(), days = 14, limit = 6 } = {}) {
  const mics = new Set(['XMIL', 'XETR']);
  for (const a of assets) { const m = calendarFor(a); if (EXCHANGES[m]) mics.add(m); }
  const markets = ORDER.filter(m => mics.has(m)).map(mic => {
    const ex = EXCHANGES[mic];
    const st = marketState(mic, now);
    const date = localDate(mic, now);
    const s = sessionOf(mic, date);
    const next = upcoming(mic, date, { limit: 1, days: 120 })[0] || null;
    return {
      mic, name: ex.name, tz: ex.tz, ...st,
      todayClose: s?.early ? s.close : null,
      nextHoliday: next ? { date: next.date, name: next.name, status: next.status, close: next.close, verified: next.verified } : null,
      verifiedTo: ex.verifiedTo,
    };
  });
  const hasCrypto = assets.some(a => a.type === 'crypto');

  const events = [];
  if (store) {
    const cur = new Set();
    for (const a of assets) for (const c of currenciesOf(a)) cur.add(c);
    for (const e of store.next(now, { limit: 50, days })) {
      if (!cur.has(e.currency || EVENT_CURRENCY[e.type])) continue;
      events.push({ time: e.time, type: e.type, name: e.name || LABEL[e.type] || e.type, currency: e.currency || EVENT_CURRENCY[e.type] });
    }
    const today = new Date(now).toISOString().slice(0, 10);
    const until = new Date(now + days * DAY).toISOString().slice(0, 10);
    for (const a of assets.filter(x => x.type === 'stock')) {
      const e = store.earnings(a.symbol);
      for (const x of e?.dates || []) {
        if (x.date < today || x.date > until) continue;
        const mic = calendarFor(a);
        const s = EXCHANGES[mic] ? sessionOf(mic, x.date) : null;
        const time = s ? (x.hour === 'amc' ? s.close : s.open) : Date.parse(`${x.date}T12:00:00Z`);
        events.push({ time, type: 'EARNINGS', name: `${a.symbol} earnings${x.hour === 'amc' ? ' (after the close)' : x.hour === 'bmo' ? ' (before the open)' : ''}`, symbol: a.symbol, dateOnly: !s });
      }
    }
  }
  events.sort((a, b) => a.time - b.time);
  return { at: now, markets, crypto: hasCrypto, events: events.slice(0, limit), eventsLoaded: !!store?.covers?.(now) };
}
