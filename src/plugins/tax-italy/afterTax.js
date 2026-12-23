/**
 * Profit after tax (tax step 5), worked out from the year's report (year.js + carry.js), never on its own:
 *  - taxShares: each counted sale's part of its basket's tax. The basket's tax is split among its winning
 *    sales by their gains, so the parts add up to the basket's tax; a losing sale pays none and is shown with
 *    the tax its loss took off the gains of the same basket that year.
 *  - yearAfterTax: profit before tax - income tax - year-end duties (IVAFE, crypto tax) = profit after tax.
 *  - openEstimate: the open positions as if sold now. The extra tax is the year's tax with those sales minus
 *    the tax without them, so this year's losses and the losses carried in are used as the rules say.
 */
import { lotBasket } from './year.js';

const round2 = (v) => Math.round(v * 100) / 100;

/**
 * The year's counted lots with { taxShare, taxSaved, afterTax } (euro; taxShare null when the basket has no
 * rate that year). report: the year's report after carry.js (baskets with gains, losses, rate, tax).
 */
export function taxShares(report) {
  const basketOf = Object.fromEntries((report?.baskets || []).map((b) => [b.id, b]));
  const winners = {}; // basket -> winning lots, in order
  for (const l of report?.lots || []) if (l.gainEur > 0) (winners[lotBasket(l)] ||= []).push(l);
  const share = new Map();
  for (const [id, list] of Object.entries(winners)) {
    const b = basketOf[id];
    if (!b || b.tax === null) { for (const l of list) share.set(l, null); continue; }
    const gains = list.reduce((s, l) => s + l.gainEur, 0);
    let given = 0;
    list.forEach((l, i) => {
      // the last one takes what rounding left, so the parts add up to the basket's tax to the cent
      const part = i === list.length - 1 ? round2(b.tax - given) : round2(b.tax * l.gainEur / gains);
      given += part;
      share.set(l, part);
    });
  }
  return (report?.lots || []).map((l) => {
    const b = basketOf[lotBasket(l)];
    if (l.gainEur > 0) {
      const taxShare = share.get(l) ?? null;
      return { ...l, taxShare, taxSaved: 0, afterTax: round2(l.gainEur - (taxShare || 0)) };
    }
    // a loss lowers the gains of its basket that year: at most the gains there were, shared among the losses
    const saved = b && b.rate !== null && b.losses > 0 ? -l.gainEur * Math.min(1, b.gains / b.losses) * b.rate / 100 : 0;
    return { ...l, taxShare: b?.rate === null ? null : 0, taxSaved: round2(saved), afterTax: round2(l.gainEur) };
  });
}

/**
 * The year in one line: { profit, incomeTax, duties, taxes, afterTax, taxPct, counted, notCounted }.
 * profit = the counted sales' gains in euro (fees included); duties = the year-end duties paid (after the
 * 12 euro rule), 0 when not given; taxPct = the share of the profit that goes in taxes (null without a profit).
 */
export function yearAfterTax(report, { duties = 0 } = {}) {
  const profit = round2((report?.lots || []).reduce((s, l) => s + l.gainEur, 0));
  const incomeTax = report?.tax || 0;
  const taxes = round2(incomeTax + duties);
  return {
    profit, incomeTax, duties: round2(duties), taxes, afterTax: round2(profit - taxes),
    taxPct: profit > 0 ? round2(taxes / profit * 100) : null,
    counted: report?.lots?.length || 0, notCounted: report?.excluded?.length || 0,
  };
}

/**
 * The open positions as if sold now: { positions: [{ id, gainEur, ccy, sellRate }], gain, extraTax, afterTax,
 * notCounted: [{ id, why }] }. before / after = this year's report without and with those sales (the
 * estimated lots carry `estimate: true`).
 */
export function openEstimate(before, after) {
  const mine = (list) => (list || []).filter((l) => l.estimate);
  const positions = mine(after?.lots).map((l) => ({ id: l.id, gainEur: round2(l.gainEur), ccy: l.ccy, sellRate: l.sellRate || null, notes: l.notes || [] }));
  const gain = round2(positions.reduce((s, p) => s + p.gainEur, 0));
  const extraTax = round2((after?.tax || 0) - (before?.tax || 0));
  return {
    positions, gain, extraTax, afterTax: round2(gain - extraTax),
    notCounted: mine(after?.excluded).map((l) => ({ id: l.id, why: l.why })),
  };
}

/**
 * The sales the open positions would make now, as trades the lot readers take (marked estimate: true).
 * Real money: one sell per open real buy at the last price, its fee at the buy fee's rate.
 * holdings: realHoldings() still open; priceOf(id) -> last price or null. Returns { trades, missing }.
 */
export function realSalesNow(holdings, buys, priceOf, now) {
  const trades = [];
  const missing = [];
  for (const h of holdings) {
    if (h.sellAt != null) continue;
    const price = priceOf(h.id);
    if (!(price > 0)) { missing.push({ id: h.id, why: 'no price now' }); continue; }
    const buy = buys[h.id];
    const feeRate = buy && buy.price > 0 && buy.qty > 0 ? (buy.fee || 0) / (buy.qty * buy.price) : 0;
    trades.push({ side: 'sell', symbol: h.id, qty: h.qty, price, fee: h.qty * price * feeRate, ...(h.short ? { short: true } : {}), time: now, estimate: true }); // a short: bought back now
  }
  return { trades, missing };
}

/**
 * Paper: one sale per open paper position at its last price, with its profit after both fees (the sell fee
 * at the position's fee rate; no slippage, no commission on the sale; a stock in another currency keeps the
 * exchange rate of its buy, the paper account gives no newer one). account: handle.paperAccount().
 */
export function paperSalesNow(account, now) {
  const trades = [];
  const missing = [];
  for (const p of account?.positions || []) {
    const price = account.lastPrices?.[p.symbol];
    if (!(price > 0)) { missing.push({ id: p.symbol, why: 'no price now' }); continue; }
    const fx = p.fx ?? 1;
    const gross = p.qty * (price - p.entry) * fx * (p.short ? -1 : 1);
    const sellFee = p.qty * price * (p.feePct || 0) * fx;
    trades.push({ side: 'sell', symbol: p.symbol, qty: p.qty, price, pnl: (gross - sellFee - (p.entryFee || 0)) * (p.accountFx ?? 1), short: !!p.short, time: now, estimate: true });
  }
  return { trades, missing };
}
