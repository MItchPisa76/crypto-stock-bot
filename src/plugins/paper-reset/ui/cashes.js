/** The "which currency" part of the paper-reset dialog. No React. */
import { amountOf } from './amount.js';

/** The two currencies of the dialog, the account's own first: its cashes, or with one cash that one and an empty other one. */
export const cashesOf = (status, own) => status.wallets || [{ ccy: own, equity: status.equity }, { ccy: own === 'EUR' ? 'USD' : 'EUR', equity: 0 }];

/** What the dialog starts with: no cash picked (so nothing goes by accident), each amount filled with that cash's value now (two decimals; empty for no money). */
export const firstForm = (wallets) => Object.fromEntries(wallets.map((w) => [w.ccy, { on: false, text: w.equity > 0 ? String(Math.round(w.equity * 100) / 100) : '' }]));

/** The request body's `amounts`, { USD: 5000 }, or null while nothing is picked or a picked amount is not valid. */
export function amountsOf(form) {
  const picked = Object.entries(form).filter(([, f]) => f.on);
  const amounts = picked.map(([ccy, f]) => [ccy, amountOf(f.text)]);
  return amounts.length && amounts.every(([, n]) => n !== null) ? Object.fromEntries(amounts) : null;
}

/** The open paper positions paid from this cash; `own` = the account's currency, whose positions carry no `wallet`. */
export const openIn = (positions, ccy, own) => (positions || []).filter((p) => !p.live && (p.wallet ?? own) === ccy).length;

const NAMES = { USD: 'dollar', EUR: 'euro' };
export const cashName = (ccy) => NAMES[ccy] || ccy;

/** What the reset deletes and what stays, one sentence each: [{ kind: 'gone' | 'stays' | 'new', text }]. `two` = both cashes exist already. */
export function effects(form, positions, own, two = true) {
  const ccys = Object.keys(form);
  const picked = ccys.filter((c) => form[c].on);
  if (!picked.length) return [];
  const opens = (c) => !two && c !== own; // this cash does not exist yet
  const gone = picked.map((c) => {
    if (opens(c)) return { kind: 'new', text: `New: a ${cashName(c)} cash. Assets priced in ${cashName(c)} are bought from it from now on.` };
    const n = openIn(positions, c, own);
    return { kind: 'gone', text: `Deleted: ${n ? `${n} open ${cashName(c)} ${n === 1 ? 'position' : 'positions'} and ` : ''}all closed ${cashName(c)} trades.` };
  });
  const kept = ccys.filter((c) => !form[c].on && !opens(c)).map((c) => ({ kind: 'stays', text: `Stays: the ${cashName(c)} cash, its positions and its trades.` }));
  const chart = picked.length === ccys.length || (!two && picked[0] === own) // the whole paper account
    ? { kind: 'gone', text: 'Deleted: the account-value chart, which starts again.' }
    : { kind: 'stays', text: 'Stays: the account-value chart, with a step where the money changes.' };
  return [...gone, ...kept, chart];
}
