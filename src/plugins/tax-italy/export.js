/**
 * CSV files of a tax year, for an adviser: the sales (quadro RT / RM) and the holdings abroad (quadro RW, IVAFE,
 * IVCA: one row per line of the quadro, its columns named). Written for a spreadsheet set to Italian: fields
 * split by ";", decimals with ",", days as YYYY-MM-DD.
 */
import { romeDay } from './currency.js';
import { CATEGORIES } from './rules.js';
import { lotBasket } from './year.js';

const SEP = ';';

/** One field: numbers with a decimal comma, text quoted when it holds the separator, a quote or a new line. */
export function field(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1e6) / 1e6).replace('.', ',') : '';
  // text starting like a formula (=, +, -, @) gets a ' in front, so a spreadsheet shows it and never runs it
  const s = /^[=+\-@\t\r]/.test(String(v)) ? `'${v}` : String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csv = (rows) => `${rows.map((r) => r.map(field).join(SEP)).join('\r\n')}\r\n`;

const dayOf = (ms) => (ms == null ? '' : romeDay(ms));

/** The year's sales: counted ones, then the ones not counted with the reason. */
export function tradesCsv(report) {
  const head = ['asset', 'category', 'basket', 'bought', 'sold', 'quantity', 'currency', 'buy price', 'sell price', 'buy fee', 'sell fee', 'buy rate (euro per unit)', 'sell rate (euro per unit)', 'cost in euro', 'proceeds in euro', 'gain in euro', 'counted', 'notes', 'tax share in euro', 'after tax in euro'];
  const row = (l, counted, why) => [
    l.id, CATEGORIES[l.category]?.label || l.category, counted ? lotBasket(l) : '', dayOf(l.openedAt), dayOf(l.closedAt), l.qty, l.ccy,
    l.buyPrice, l.sellPrice, l.buyFee, l.sellFee, l.buyRate?.rate ?? (l.ccy === 'EUR' ? 1 : null), l.sellRate?.rate ?? (l.ccy === 'EUR' ? 1 : null),
    l.costEur, l.proceedsEur, l.gainEur, counted ? 'yes' : 'no', [why, ...(l.notes || [])].filter(Boolean).join('; '),
    // taxShares (afterTax.js): the sale's part of its basket's tax; new columns go last, so older sheets still line up
    counted ? l.taxShare ?? null : null, counted ? l.afterTax ?? null : null,
  ];
  return csv([head, ...report.lots.map((l) => row(l, true)), ...report.excluded.map((l) => row(l, false, l.why))]);
}

/** The year's holdings abroad: the quadro RW lines and the duty of each; lines not counted at the end. */
export function holdingsCsv(duties) {
  // the quadro RW columns: 1 ownership, 3 code, 4 country, 5 share, 7 start value, 8 end value, 10 days, 16 monitoring only
  const head = ['source', 'holding', 'col. 1 ownership', 'col. 3 code', 'col. 4 country', 'col. 5 share %', 'col. 7 start value in euro', 'col. 8 end value in euro', 'from', 'to', 'col. 10 days', 'duty', 'rate %', 'flat euro', 'amount in euro', 'col. 16 monitoring only', 'in quadro RW', 'notes'];
  const rows = duties.lines.map((l) => [
    l.source === 'bot' ? 'bot' : 'entered by hand', l.label, duties.possession, l.code, l.country, l.sharePct, l.startValue, l.endValue,
    l.startDay || '', l.endDay || '', l.duty ? l.days : '', l.duty === 'ivca' ? 'IVCA' : l.duty ? 'IVAFE' : 'none', l.ratePct, l.flat ?? null, l.amount,
    l.monitored && !l.amount ? 'yes' : '', l.monitored ? 'yes' : 'no', [l.estimate ? 'estimate: held to 31 December at today\'s price' : '', ...(l.notes || [])].filter(Boolean).join('; '),
  ]);
  const left = duties.excluded.map((l) => ['bot', l.label, '', l.code, l.country, '', '', '', l.startDay, l.endDay, l.days, '', '', '', '', '', 'not counted', l.why]);
  const totals = [[], ['total IVAFE', duties.ivafe, 'to pay', duties.pay.ivafe], ['total crypto tax', duties.ivca, 'to pay', duties.pay.ivca], [`not paid when ${duties.minPayment} euro or less`]];
  return csv([head, ...rows, ...left, ...totals]);
}
