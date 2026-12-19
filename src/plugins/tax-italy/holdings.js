/**
 * What the bot held with real money, and for how long: one holding per real buy, ended by the sale that closes
 * it (the bot holds one position per asset, so a sale closes the last buy) or still open. The year-end duties
 * (duties.js) are worked out on these. Days are Italian calendar days, like the tax year.
 */
import { categoryOf } from './rules.js';
import { tradeCurrency, romeDay } from './currency.js';

const timeOf = (t) => t.at ?? t.time;
const venueOf = (id) => String(id).split(':')[0];

/** Real-money holdings from handle.realTrades() (oldest first): { id, venue, category, ccy, qty, buyAt, buyPrice, sellAt, sellPrice }. */
export function realHoldings(trades, { assets = {}, categories = {} } = {}) {
  const open = {};
  const out = [];
  for (const t of trades || []) {
    if (t.side === 'buy') {
      const asset = assets[t.symbol] || { id: t.symbol, symbol: t.symbol.split(':').slice(1).join(':'), type: 'unknown' };
      const h = { id: t.symbol, venue: asset.venue || venueOf(t.symbol), category: categoryOf(asset, categories), ccy: tradeCurrency(asset).ccy, qty: t.qty, buyAt: timeOf(t), buyPrice: t.price, sellAt: null, sellPrice: null, ...(t.short ? { short: true } : {}) }; // a short: from its opening sale to its buy-back
      open[t.symbol] = h;
      out.push(h);
    } else if (t.side === 'sell' && open[t.symbol]) {
      Object.assign(open[t.symbol], { sellAt: timeOf(t), sellPrice: t.price });
      delete open[t.symbol];
    }
  }
  return out;
}

const DAY_MS = 86_400_000;
const dayNumber = (day) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
/** Days from one 'YYYY-MM-DD' to another, both counted. */
export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from) + 1;
export const daysInYear = (year) => daysBetween(`${year}-01-01`, `${year}-12-31`);

/**
 * The part of a holding in one tax year, or null when it was not held that year.
 * today: 'YYYY-MM-DD' in Italy. In the year still running an open holding is counted to 31 December, as if
 * kept (estimate: true).
 * Returns { startDay, endDay, days, boughtInYear, soldInYear, estimate }.
 */
export function partInYear(h, year, today) {
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  const buyDay = romeDay(h.buyAt);
  const sellDay = h.sellAt == null ? null : romeDay(h.sellAt);
  if (buyDay > last || (sellDay && sellDay < first)) return null;
  if (!sellDay && today < first) return null;
  const boughtInYear = buyDay >= first;
  const soldInYear = !!sellDay && sellDay <= last;
  const startDay = boughtInYear ? buyDay : first;
  const endDay = soldInYear ? sellDay : last;
  return { startDay, endDay, days: daysBetween(startDay, endDay), boughtInYear, soldInYear, estimate: !soldInYear && today <= last };
}
