/**
 * Closed trades as tax lots: one per sale, with the buy it closes. For real money the buy and sell records of
 * the live desk are paired by asset (the bot holds one position per asset, so a sale closes the last buy).
 * The gain in euro = proceeds at the sell day's rate - cost at the buy day's rate (both fees included as costs).
 * A real short (entry record side 'buy' + short: true, exit side 'sell' + short: true) is one lot too: sold at the
 * open, bought back at the close, taxed in the year it is closed; its proceeds take the open day's rate and its
 * cost the close day's rate (each amount at the day it was received or paid, TUIR art. 9).
 * A paper trade's profit is already in the paper account's money (fees and slippage included).
 */
import { categoryOf } from './rules.js';
import { tradeCurrency, pricedInStablecoin, romeDay, eurRate } from './currency.js';

const timeOf = (t) => t.at ?? t.time;

/**
 * A lot without a rate: `missing` names the days, and the reason when the rate book gave one; `rateNeeds` =
 * the { ccy, day } it waits for (the plugin downloads those).
 */
function noRate(lot, ccy, days, answers) {
  const gone = days.filter((_, i) => !answers[i].rate);
  const why = [...new Set(answers.map((a) => a.why).filter(Boolean))];
  lot.missing = `no ${ccy} to euro rate for ${gone.join(' and ')}${why.length ? ` (${why.join('; ')})` : ''}`;
  lot.rateNeeds = gone.map((day) => ({ ccy, day }));
}

/** Real-money lots from handle.realTrades() (oldest first). assets: id -> asset. rates(ccy, day) -> EUR per unit. */
export function realLots(trades, { assets = {}, categories = {}, rates = null } = {}) {
  const open = {};
  const lots = [];
  for (const t of trades || []) {
    if (t.side === 'buy') { open[t.symbol] = t; continue; }
    if (t.side !== 'sell') continue;
    const asset = assets[t.symbol] || { id: t.symbol, symbol: t.symbol.split(':').slice(1).join(':'), type: 'unknown' };
    const buy = open[t.symbol];
    delete open[t.symbol];
    const { ccy, note } = tradeCurrency(asset);
    const short = !!(t.short || buy?.short);
    const entryFee = buy ? (buy.fee || 0) * (buy.qty > 0 ? Math.min(1, t.qty / buy.qty) : 1) : null;
    // a long buys at the open and sells at the close; a short sells at the open and buys back at the close
    const sides = short
      ? { sellPrice: buy?.price ?? null, sellFee: entryFee, buyPrice: t.price, buyFee: t.fee || 0 }
      : { sellPrice: t.price, sellFee: t.fee || 0, buyPrice: buy?.price ?? null, buyFee: entryFee };
    const lot = {
      id: t.symbol, money: 'real', category: categoryOf(asset, categories), ccy, notes: note ? [note] : [],
      openedAt: buy ? timeOf(buy) : null, closedAt: timeOf(t), qty: t.qty, ...sides,
      stablecoin: pricedInStablecoin(asset),
      ...(short ? { short: true } : {}),
      ...(t.estimate ? { estimate: true } : {}), // a sale as if made now (afterTax.js), never a real one
    };
    if (short) lot.notes.push('short: sold when opened, bought back when closed, taxed in the year it was closed');
    if (!buy) { lot.missing = `no ${short ? 'opening sale' : 'buy'} found for this ${short ? 'buy-back' : 'sale'} (from before the trade list was kept)`; lots.push(lot); continue; }
    const days = [romeDay(lot.openedAt), romeDay(lot.closedAt)];
    const asked = short ? [days[1], days[0]] : days; // [buy day, sell day]
    const [rBuy, rSell] = asked.map((d) => eurRate(ccy, d, rates));
    if (!rBuy.rate || !rSell.rate) { noRate(lot, ccy, asked, [rBuy, rSell]); lots.push(lot); continue; }
    if (ccy !== 'EUR') { lot.buyRate = { ...rBuy, asked: asked[0] }; lot.sellRate = { ...rSell, asked: asked[1] }; } // euro per unit, its day, the trade's day
    lot.costEur = (lot.qty * lot.buyPrice + lot.buyFee) * rBuy.rate;
    lot.proceedsEur = (lot.qty * lot.sellPrice - lot.sellFee) * rSell.rate;
    lot.gainEur = lot.proceedsEur - lot.costEur;
    lots.push(lot);
  }
  return lots;
}

/**
 * Paper lots, as a what-if: each paper sale's profit (pnl, after both fees) in the paper account's currency.
 * accountCcy 'EUR' = already euro; else converted at the sale day's rate.
 */
export function paperLots(trades, { assets = {}, categories = {}, accountCcy = 'EUR', rates = null } = {}) {
  const lots = [];
  const opened = {}; // the last buy per asset: when the position was opened (shown only)
  for (const t of trades || []) {
    if (t.side === 'buy') { opened[t.symbol] = timeOf(t); continue; }
    if (t.side !== 'sell' || !Number.isFinite(t.pnl)) continue;
    const asset = assets[t.symbol] || { id: t.symbol, type: 'unknown' };
    const lot = { id: t.symbol, money: 'paper', category: categoryOf(asset, categories), ccy: accountCcy, notes: [], openedAt: opened[t.symbol] ?? null, closedAt: timeOf(t), qty: t.qty, short: !!t.short, stablecoin: pricedInStablecoin(asset), ...(t.estimate ? { estimate: true } : {}) };
    const asked = [romeDay(lot.closedAt)];
    const r = eurRate(accountCcy, asked[0], rates);
    if (!r.rate) { noRate(lot, accountCcy, asked, [r]); lots.push(lot); continue; }
    if (accountCcy !== 'EUR') lot.sellRate = { ...r, asked: asked[0] };
    lot.gainEur = t.pnl * r.rate;
    lots.push(lot);
  }
  return lots;
}
