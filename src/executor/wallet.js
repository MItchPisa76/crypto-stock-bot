/**
 * The paper account's second cash, in the other main currency: a dollar account can keep part of its money in
 * euro, a euro account in dollars. It lives in the executor as `executor.wallet` (null = one cash, as always):
 *   { ccy, cash, rate, share }  cash in its own currency; rate = account money for one unit of it;
 *   share = its part of the account when money was last moved (a fresh account is split the same way).
 * An asset priced in that currency then trades from it: its position and trades carry `wallet: ccy`, and every
 * amount on them (margin, fees, profit) is in that currency. Everything else stays in the account's own cash.
 * Only the account totals need the rate. Paper only.
 */
import { quoteOf } from '../utils/money.js';

// stablecoins count as the currency they follow, as in the dashboard ($ and € signs in utils/money.js)
const SAME_AS = { USDT: 'USD', USDC: 'USD', FDUSD: 'USD', BUSD: 'USD', DAI: 'USD', EURC: 'EUR' };

/** The currency the second cash may have, for this account currency. */
export const otherCurrency = (account) => (account === 'EUR' ? 'USD' : 'EUR');

/** The wallet an asset trades from: the second cash's currency, or null = the account's own cash. */
export function walletFor(executor, assetId) {
  const quote = quoteOf(assetId);
  return executor.wallet && (SAME_AS[quote] || quote) === executor.wallet.ccy ? executor.wallet.ccy : null;
}

/** Account money for one unit of the money a position or trade is in (1 = account money already). */
export const walletRate = (executor, wallet) => (wallet && executor.wallet?.ccy === wallet ? executor.wallet.rate : 1);

const goodRate = (rate) => Number.isFinite(rate) && rate > 0;

/** A newer exchange rate. The account value changes with it, as real money in another currency would. */
export function setWalletRate(executor, rate) {
  if (!executor.wallet || !goodRate(rate)) return false;
  executor.wallet.rate = rate;
  return true;
}

/**
 * Move paper cash between the two currencies at `rate` (account money for one unit of `ccy`), without a cost:
 * the account value stays the same. `amount` is in the currency it leaves: `into` true = account money into
 * `ccy`, false = back. The first move into it opens the second cash.
 */
export function moveCash(executor, { ccy, into, amount, rate }) {
  if (!goodRate(rate)) throw new Error('No exchange rate yet: try again in a few minutes.');
  if (!(Number.isFinite(amount) && amount > 0)) throw new Error('Type an amount above 0.');
  if (!into && !executor.wallet) throw new Error(`There is no ${ccy} cash.`);
  const free = into ? executor.cash : executor.wallet.cash;
  if (amount > free + 0.005) throw new Error(`Not enough free cash: at most ${free.toFixed(2)}.`);
  const out = Math.min(amount, free); // the page rounds to cents
  executor.wallet ||= { ccy, cash: 0, rate, share: 0 };
  const w = executor.wallet;
  w.rate = rate;
  if (into) { executor.cash -= out; w.cash += out / rate; } else { w.cash -= out; executor.cash += out * rate; }
  const total = executor.getEquity();
  w.share = total > 0 ? Math.min(1, Math.max(0, (executor.equityOf(w.ccy) * w.rate) / total)) : 0;
}

/** Open the second cash, empty, at `rate`; nothing happens when it is open already. */
export function openWallet(executor, ccy, rate) {
  if (executor.wallet) return;
  if (!goodRate(rate)) throw new Error('No exchange rate yet: try again in a few minutes.');
  executor.wallet = { ccy, cash: 0, rate, share: 0 };
}

/** Back to one cash: everything returns at `rate`. Refused while a position trades from the second cash. */
export function closeWallet(executor, rate) {
  const w = executor.wallet;
  if (!w) return;
  if (!goodRate(rate)) throw new Error('No exchange rate yet: try again in a few minutes.');
  if (Object.values(executor.positions).some((p) => p.wallet)) throw new Error(`Close the open ${w.ccy} positions first.`);
  executor.cash += w.cash * rate;
  executor.wallet = null;
}

/** A fresh account: split the starting cash the way it was split before. */
export function splitStart(executor) {
  const w = executor.wallet;
  if (!w) return;
  const part = executor.startingEquity * w.share;
  executor.cash = executor.startingEquity - part;
  w.cash = part / w.rate;
}

/** The trading profit in one cash, in its own money: its closed trades and its open positions now, after the fees paid. */
function profitOf(executor, wallet) {
  const mine = (x) => (x.wallet ?? null) === wallet;
  const closed = executor.trades.filter((t) => mine(t) && t.side === 'sell').reduce((sum, t) => sum + t.pnl, 0);
  const open = Object.values(executor.positions).filter(mine);
  const cash = wallet ? executor.wallet.cash : executor.cash;
  return closed + executor.equityOf(wallet) - cash - open.reduce((sum, p) => sum + p.margin + (p.entryFee || 0), 0);
}

/**
 * Start one of the two cashes again (`wallet` = the second one's currency, null = the account's own) with `amount` in
 * its own money: its positions and trades go, the other cash keeps everything. The starting amount of the account is
 * set so that the profit since the start is the profit of the cash that stays. Returns the number of positions dropped.
 */
export function resetCash(executor, wallet, amount) {
  const w = executor.wallet;
  const goes = (x) => (x.wallet ?? null) === wallet;
  const other = wallet ? null : w.ccy;
  const keptProfit = profitOf(executor, other) * walletRate(executor, other);

  const dropped = Object.values(executor.positions).filter(goes);
  for (const p of dropped) delete executor.positions[p.symbol];
  executor.statsFrom = executor.trades.slice(0, executor.statsFrom).filter((t) => !goes(t)).length;
  executor.trades = executor.trades.filter((t) => !goes(t));
  if (wallet) w.cash = amount; else executor.cash = amount;

  const total = executor.getEquity();
  w.share = (executor.equityOf(w.ccy) * w.rate) / total;
  const start = total - keptProfit;
  executor.setStart(start > 0 ? start : total);
  return dropped.length;
}

/** Start both cashes again: `own` in account money, `second` in the second cash's money. */
export function resetBothCashes(executor, own, second) {
  const w = executor.wallet;
  const total = own + second * w.rate;
  w.share = (second * w.rate) / total;
  executor.startFresh(total);
  executor.cash = own; // exactly what was typed, without rounding dust
  w.cash = second;
}

/**
 * The saved second cash, checked. When the account itself is now in that currency (ACCOUNT_CURRENCY changed) the
 * two are one (also when a damaged file has no usable rate): its cash is added and its positions become ordinary ones.
 */
export function restoreWallet(executor, saved, account) {
  executor.wallet = null;
  if (!saved || !Number.isFinite(saved.cash)) return;
  if (saved.ccy === account || !goodRate(saved.rate)) {
    executor.cash += saved.cash;
    for (const p of Object.values(executor.positions)) delete p.wallet;
    for (const t of executor.trades) { delete t.wallet; delete t.walletFx; }
    return;
  }
  executor.wallet = { ccy: saved.ccy, cash: saved.cash, rate: saved.rate, share: Number.isFinite(saved.share) ? saved.share : 0 };
}
