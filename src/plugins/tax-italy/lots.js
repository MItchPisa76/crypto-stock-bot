/**
 * Closed trades as tax lots: one per sale, with the buy it closes. For real money the buy and sell records of
 * the live desk are paired by asset (the bot holds one position per asset, so a sale closes the last buy).
 * The gain in euro = proceeds at the sell day's rate - cost at the buy day's rate (both fees included as costs).
 * A paper trade's profit is already in the paper account's money (fees and slippage included).
 */
import { categoryOf } from './rules.js';
import { tradeCurrency, pricedInStablecoin, romeDay, eurRate } from './currency.js';

const timeOf = (t) => t.at ?? t.time;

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
    const lot = {
      id: t.symbol, money: 'real', category: categoryOf(asset, categories), ccy, notes: note ? [note] : [],
      openedAt: buy ? timeOf(buy) : null, closedAt: timeOf(t), qty: t.qty, sellPrice: t.price, sellFee: t.fee || 0,
      buyPrice: buy?.price ?? null, buyFee: buy ? (buy.fee || 0) * (buy.qty > 0 ? Math.min(1, t.qty / buy.qty) : 1) : null,
      stablecoin: pricedInStablecoin(asset),
    };
    if (!buy) { lot.missing = 'no buy found for this sale (from before the trade list was kept)'; lots.push(lot); continue; }
    const rBuy = eurRate(ccy, romeDay(lot.openedAt), rates);
    const rSell = eurRate(ccy, romeDay(lot.closedAt), rates);
    if (rBuy === null || rSell === null) { lot.missing = `no ${ccy} to euro rate for ${[rBuy === null && romeDay(lot.openedAt), rSell === null && romeDay(lot.closedAt)].filter(Boolean).join(' and ')}`; lots.push(lot); continue; }
    lot.costEur = (lot.qty * lot.buyPrice + lot.buyFee) * rBuy;
    lot.proceedsEur = (lot.qty * lot.sellPrice - lot.sellFee) * rSell;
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
    const lot = { id: t.symbol, money: 'paper', category: categoryOf(asset, categories), ccy: accountCcy, notes: [], openedAt: opened[t.symbol] ?? null, closedAt: timeOf(t), qty: t.qty, short: !!t.short, stablecoin: pricedInStablecoin(asset) };
    const r = eurRate(accountCcy, romeDay(lot.closedAt), rates);
    if (r === null) { lot.missing = `no ${accountCcy} to euro rate for ${romeDay(lot.closedAt)}`; lots.push(lot); continue; }
    lot.gainEur = t.pnl * r;
    lots.push(lot);
  }
  return lots;
}
