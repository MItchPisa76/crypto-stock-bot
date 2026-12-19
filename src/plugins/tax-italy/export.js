/**
 * CSV files of a tax year, for an adviser: the sales (quadro RT / RM) and the holdings abroad (quadro RW, IVAFE,
 * IVCA). Written for a spreadsheet set to Italian: fields split by ";", decimals with ",", days as YYYY-MM-DD.
 */
import { romeDay } from './currency.js';
import { CATEGORIES } from './rules.js';

const SEP = ';';

/** One field: numbers with a decimal comma, text quoted when it holds the separator, a quote or a new line. */
export function field(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1e6) / 1e6).replace('.', ',') : '';
  const s = String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csv = (rows) => `${rows.map((r) => r.map(field).join(SEP)).join('\r\n')}\r\n`;

const dayOf = (ms) => (ms == null ? '' : romeDay(ms));
const basketOf = (l) => {
  const cat = CATEGORIES[l.category];
  return l.gainEur >= 0 && cat?.gainBasket ? cat.gainBasket : cat?.basket;
};

/** The year's sales: counted ones, then the ones not counted with the reason. */
export function tradesCsv(report) {
  const head = ['asset', 'category', 'basket', 'bought', 'sold', 'quantity', 'currency', 'buy price', 'sell price', 'buy fee', 'sell fee', 'buy rate (euro per unit)', 'sell rate (euro per unit)', 'cost in euro', 'proceeds in euro', 'gain in euro', 'counted', 'notes'];
  const row = (l, counted, why) => [
    l.id, CATEGORIES[l.category]?.label || l.category, counted ? basketOf(l) : '', dayOf(l.openedAt), dayOf(l.closedAt), l.qty, l.ccy,
    l.buyPrice, l.sellPrice, l.buyFee, l.sellFee, l.buyRate?.rate ?? (l.ccy === 'EUR' ? 1 : null), l.sellRate?.rate ?? (l.ccy === 'EUR' ? 1 : null),
    l.costEur, l.proceedsEur, l.gainEur, counted ? 'yes' : 'no', [why, ...(l.notes || [])].filter(Boolean).join('; '),
  ];
  return csv([head, ...report.lots.map((l) => row(l, true)), ...report.excluded.map((l) => row(l, false, l.why))]);
}

/** The year's holdings abroad: the quadro RW lines and the duty of each; lines not counted at the end. */
export function holdingsCsv(duties) {
  const head = ['source', 'holding', 'RW code (to check)', 'ownership code', 'country', 'share %', 'start value in euro', 'end value in euro', 'from', 'to', 'days', 'duty', 'rate %', 'flat euro', 'amount in euro', 'in quadro RW', 'notes'];
  const rows = duties.lines.map((l) => [
    l.source === 'bot' ? 'bot' : 'entered by hand', l.label, l.code, duties.possession, l.country, l.sharePct, l.startValue, l.endValue,
    l.startDay || '', l.endDay || '', l.days, l.duty === 'ivca' ? 'IVCA' : 'IVAFE', l.ratePct, l.flat ?? null, l.amount,
    l.monitored ? 'yes' : 'no', [l.estimate ? 'estimate: held to 31 December at today\'s price' : '', ...(l.notes || [])].filter(Boolean).join('; '),
  ]);
  const left = duties.excluded.map((l) => ['bot', l.label, '', '', l.country, '', '', '', l.startDay, l.endDay, l.days, '', '', '', '', 'not counted', l.why]);
  return csv([head, ...rows, ...left]);
}
