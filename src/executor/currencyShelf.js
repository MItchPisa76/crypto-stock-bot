/**
 * A currency that is switched off (src/currencies.js) leaves the paper account: its cash, positions and trades are put
 * on `executor.shelf`, saved with the account, and come back unchanged when the currency is on again.
 *
 *   shelf = { off, account, positions, trades, statsFrom, start, wallet?, cash?, rate, share }
 *     account    the account's own currency when it was put away (ACCOUNT_CURRENCY)
 *     statsFrom  how many of its trades are from before the last statistics reset
 *     start      its part of the starting amount, in `account` money, so the profit since the start stays right
 *
 * Two cases:
 *   another currency is off   its positions, trades and second cash (wallet.js) go; the account's own cash stays
 *   the account's own is off  everything paid from it goes; the second cash becomes the whole account
 */
import { profitOf } from './wallet.js';

/** What an open position has made so far, in the money of its cash. */
const openProfit = (executor, p) => executor.positionValue(p) - p.margin - (p.entryFee || 0);

/** Take the trades for which `goes` is true out of the account: { trades, statsFrom }. */
function takeTrades(executor, goes) {
  const before = executor.trades.slice(0, executor.statsFrom);
  const taken = { trades: executor.trades.filter(goes), statsFrom: before.filter(goes).length };
  executor.trades = executor.trades.filter((t) => !goes(t));
  executor.statsFrom = before.length - taken.statsFrom;
  return taken;
}

function takePositions(executor, goes) {
  const taken = Object.fromEntries(Object.entries(executor.positions).filter(([, p]) => goes(p)));
  for (const id of Object.keys(taken)) delete executor.positions[id];
  return taken;
}

/**
 * Why the account cannot do without `off` right now, or null. `account` = its own currency, `currencyOf(id)` = an
 * asset's currency.
 */
export function shelfProblem(executor, { off, account, name, currencyOf }) {
  if (off !== account) {
    const left = executor.equityOf(null) - Object.values(executor.positions).filter((p) => !p.wallet && currencyOf(p.symbol) === off).reduce((sum, p) => sum + executor.positionValue(p), 0);
    return left > 0 ? null : 'The paper account has no money in another currency.';
  }
  if (!executor.wallet || !(executor.equityOf(executor.wallet.ccy) > 0)) {
    return `The paper account has only ${name}: first keep part of the paper cash in the other currency (Portfolio, Paper cash).`;
  }
  // paid with the account's own money, but in an asset that stays: it cannot go and stay at the same time
  const mixed = Object.values(executor.positions).filter((p) => !p.wallet && currencyOf(p.symbol) !== off).map((p) => p.symbol);
  return mixed.length ? `Close these paper positions first, they were paid in ${name}: ${mixed.join(', ')}.` : null;
}

/** Put `off` away. The caller checked shelfProblem. */
export function putAway(executor, { off, account, currencyOf }) {
  const w = executor.wallet;
  const start = executor.startingEquity;
  const common = { off, account, rate: w?.rate ?? null, share: w?.share ?? 0 };

  if (off === account) {
    const newStart = executor.equityOf(w.ccy) - profitOf(executor, w.ccy); // in the second cash's own money
    const mine = (x) => !x.wallet;
    executor.shelf = { ...common, positions: takePositions(executor, mine), ...takeTrades(executor, mine), cash: executor.cash };
    executor.cash = w.cash;
    executor.wallet = null;
    // what stays is an ordinary account in that currency; the rate of each trade is kept for the way back
    for (const p of Object.values(executor.positions)) delete p.wallet;
    executor.trades = executor.trades.map(({ wallet, walletFx, ...t }) => ({ ...t, awayFx: walletFx }));
    executor.setStart(newStart > 0 ? newStart : executor.getEquity());
    executor.shelf.start = start - executor.startingEquity * w.rate;
    return;
  }

  // the account's own cash keeps the profit already made with this currency: that is starting money from now on
  const goes = (x) => currencyOf(x.symbol) === off;
  const before = executor.getEquity();
  const profit = executor.trades.filter((t) => goes(t) && t.side === 'sell').reduce((sum, t) => sum + t.pnl * (t.walletFx ?? 1), 0)
    + Object.values(executor.positions).filter(goes).reduce((sum, p) => sum + openProfit(executor, p) * (p.wallet ? w.rate : 1), 0);
  executor.shelf = { ...common, positions: takePositions(executor, goes), ...takeTrades(executor, goes), wallet: w };
  executor.wallet = null;
  const after = executor.getEquity();
  const newStart = start - (before - after) + profit;
  executor.setStart(newStart > 0 ? newStart : after);
  executor.shelf.start = start - executor.startingEquity;
}

/** Bring back what putAway put on the shelf. `account` = the account's own currency now (ACCOUNT_CURRENCY). */
export function bringBack(executor, account = executor.shelf?.account) {
  const s = executor.shelf;
  if (!s) return;
  let start = executor.startingEquity + s.start;
  if (s.off === s.account && account !== s.account) {
    // ACCOUNT_CURRENCY was changed meanwhile to the cash that stayed: the one that comes back is now the second cash
    start = executor.startingEquity + s.start / s.rate;
    executor.wallet = { ccy: s.off, cash: s.cash, rate: 1 / s.rate, share: 1 - s.share };
    for (const p of Object.values(s.positions)) p.wallet = s.off;
    s.trades = s.trades.map((t) => ({ ...t, wallet: s.off, walletFx: 1 / s.rate }));
  } else if (s.off === s.account) {
    const ccy = s.account === 'EUR' ? 'USD' : 'EUR';
    start = executor.startingEquity * s.rate + s.start;
    for (const p of Object.values(executor.positions)) {
      p.wallet = ccy;
      if (p.fx === 1) p.ccy = null; // a stock in this very currency: no conversion to write down, as for any other buy from this cash
    }
    executor.trades = executor.trades.map(({ awayFx, ...t }) => {
      if (t.fx === 1) { delete t.ccy; delete t.fx; }
      return { ...t, wallet: ccy, walletFx: awayFx ?? s.rate };
    });
    executor.wallet = { ccy, cash: executor.cash, rate: s.rate, share: s.share };
    executor.cash = s.cash;
  } else {
    executor.wallet = s.wallet;
  }
  Object.assign(executor.positions, s.positions);
  // the trades from before a statistics reset stay first in the list (executor.statsFrom counts them)
  const byTime = (a, b) => (a.at ?? a.time ?? 0) - (b.at ?? b.time ?? 0);
  const old = [...executor.trades.slice(0, executor.statsFrom), ...s.trades.slice(0, s.statsFrom)].sort(byTime);
  const counted = [...executor.trades.slice(executor.statsFrom), ...s.trades.slice(s.statsFrom)].sort(byTime);
  executor.trades = [...old, ...counted];
  executor.statsFrom = old.length;
  executor.shelf = null;
  executor.setStart(start > 0 ? start : executor.getEquity());
}
