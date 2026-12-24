// The paper account's second cash (src/executor/wallet.js): moving money, buying from the cash of the asset's own
// currency, account totals at the exchange rate, sizes, saving, a fresh account. Account in dollars, rate 1.25 $/€.
import test from 'node:test';
import assert from 'node:assert/strict';
import PaperExecutor from '../src/executor/paper.js';
import { closeWallet, moveCash, resetBothCashes, resetCash, restoreWallet, setWalletRate, walletFor } from '../src/executor/wallet.js';
import { RiskManager } from '../src/risk/riskManager.js';
import { Trader } from '../src/trader.js';
import { parseAsset } from '../src/assets.js';
import { traderHandle } from '../src/core/traderHandle.js';
import { paperSalesNow } from '../src/plugins/tax-italy/afterTax.js';

const EUR = 'kraken:BTC/EUR';
const USD = 'binance:BTC/USDT';
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
const quiet = { info() {}, warn() {}, error() {} };
const account = (o = {}) => new PaperExecutor(10000, { feePct: 0.001, slippagePct: 0, logger: quiet, ...o });
const split = (ex, amount = 5000) => { moveCash(ex, { ccy: 'EUR', into: true, amount, rate: 1.25 }); return ex; };

test('moving money: the account value stays, each cash is in its own money', () => {
  const ex = split(account());
  assert.equal(ex.cash, 5000);
  assert.equal(ex.wallet.cash, 4000);
  near(ex.getEquity(), 10000);
  near(ex.getStats().cash, 10000);
  near(ex.wallet.share, 0.5);
  moveCash(ex, { ccy: 'EUR', into: false, amount: 1000, rate: 1.25 });
  assert.deepEqual([ex.cash, ex.wallet.cash], [6250, 3000]);
});

test('moving money: refused without a rate, without an amount, above the free cash, or back from nothing', () => {
  const ex = account();
  for (const bad of [{ rate: null }, { rate: 0 }, { amount: 0 }, { amount: NaN }, { amount: -5 }, { amount: 10001 }, { into: false }]) {
    assert.throws(() => moveCash(ex, { ccy: 'EUR', into: true, amount: 100, rate: 1.25, ...bad }), JSON.stringify(bad));
  }
  assert.equal(ex.wallet, null, 'a refused move opens nothing');
  assert.equal(ex.cash, 10000);
});

test('walletFor: the second cash only for assets in its currency', () => {
  const ex = account();
  assert.equal(walletFor(ex, EUR), null, 'one cash: as always');
  split(ex);
  assert.deepEqual([EUR, 'kraken:BTC/EURC', USD, 'alpaca:AAPL', 'kraken:BTC/GBP'].map((id) => walletFor(ex, id)), ['EUR', 'EUR', null, null, null]);
});

test('a euro position is paid from and into the euro cash; dollars are not touched', () => {
  const ex = split(account());
  const pos = ex.open(EUR, 100, { qty: 10, wallet: 'EUR' });
  assert.equal(pos.wallet, 'EUR');
  near(ex.wallet.cash, 4000 - 1000 - 1);
  assert.equal(ex.cash, 5000);
  ex.markToMarket(EUR, { open: 110, high: 110, low: 110, close: 110, timestamp: 1 });
  near(ex.getEquity(), 5000 + (3999 + 100) * 1.25);
  const t = ex.close(EUR, 110);
  near(t.pnl, 100 - 1 - 1.1); // in euro
  assert.deepEqual([t.wallet, t.walletFx], ['EUR', 1.25]);
  near(ex.wallet.cash, 4000 + t.pnl);
  assert.equal(ex.cash, 5000);
  near(ex.getStats().realizedPnl, t.pnl * 1.25); // the statistics add up in account money
  near(ex.getStats().feesPaid, 2.1 * 1.25);
});

test('the euro cash limits a euro buy, and a liquidation costs only its margin', () => {
  const ex = split(account());
  const pos = ex.open(EUR, 100, { qty: 1000, wallet: 'EUR' });
  assert.ok(pos.qty < 40 && pos.qty > 39.9);
  assert.ok(ex.wallet.cash >= -1e-9);
  const lev = split(account());
  lev.open(EUR, 100, { qty: 10, leverage: 5, wallet: 'EUR' });
  const t = lev.markToMarket(EUR, { open: 70, high: 70, low: 70, close: 70, timestamp: 1 });
  assert.equal(t.reason, 'liquidation');
  near(lev.getEquity(), 5000 + (4000 - 200 - 1) * 1.25);
});

test('a new rate changes the account value by the euro part only; a bad one is refused', () => {
  const ex = split(account());
  assert.equal(setWalletRate(ex, 1.5), true);
  near(ex.getEquity(), 5000 + 4000 * 1.5);
  assert.equal(setWalletRate(ex, NaN), false);
  assert.equal(ex.wallet.rate, 1.5);
  assert.equal(setWalletRate(account(), 1.5), false);
});

test('back to one cash: refused with an open euro position, then everything returns', () => {
  const ex = split(account());
  ex.open(EUR, 100, { qty: 1, wallet: 'EUR' });
  assert.throws(() => closeWallet(ex, 1.25), /Close the open EUR positions/);
  ex.close(EUR, 100);
  const before = ex.getEquity();
  closeWallet(ex, 1.25);
  assert.equal(ex.wallet, null);
  near(ex.cash, before);
});

test('a fresh account is split the same way', () => {
  const ex = split(account());
  ex.open(EUR, 100, { qty: 10, wallet: 'EUR' });
  ex.startFresh(20000);
  near(ex.cash, 10000);
  near(ex.wallet.cash, 8000);
  near(ex.getEquity(), 20000);
});

test('saving: both cashes come back; one cash saves exactly as before', () => {
  assert.equal('wallet' in account().snapshot(), false);
  const ex = split(account());
  ex.open(EUR, 100, { qty: 10, wallet: 'EUR' });
  const back = account();
  back.restore(JSON.parse(JSON.stringify(ex.snapshot())));
  near(back.getEquity(), ex.getEquity());
  assert.deepEqual(back.wallet, ex.wallet);
});

test('the account itself moved to euro: the two cashes become one', () => {
  const ex = split(account());
  ex.open(EUR, 100, { qty: 10, wallet: 'EUR' });
  const saved = ex.wallet;
  restoreWallet(ex, saved, 'EUR');
  assert.equal(ex.wallet, null);
  assert.equal(ex.positions[EUR].wallet, undefined);
  near(ex.cash, 5000 + 2999);
});

const make = () => {
  const t = new Trader({ assets: [parseAsset(EUR), parseAsset(USD)], executor: account(), risk: new RiskManager({ startingEquity: 10000 }), demo: true, persist: false });
  for (const id of [EUR, USD]) t.state[id].lastPrice = 100;
  return t;
};

test('trader: each currency is sized on its own money; without a second cash nothing changes', () => {
  const t = make();
  t.live.opts.maxOrder = 1e9; // so the risk per trade decides, not the most one buy may be worth
  const whole = t.sizing(EUR, 100);
  t.movePaperCash({ into: true, amount: 5000, rate: 1.25 });
  near(t.sizing(EUR, 100).qty, whole.qty * 0.4); // 4,000 € of 10,000
  near(t.sizing(USD, 100).qty, whole.qty * 0.5); // 5,000 $ of 10,000
  t.movePaperCash({ into: false, amount: 4000, rate: 1.25 });
  assert.equal(t.sizing(EUR, 100).qty, 0, 'no euro, no euro buy');
});

test('trader: a real-money asset is still sized on the whole account', () => {
  const t = make();
  t.live.opts.maxOrder = 1e9;
  const whole = t.sizing(EUR, 100).qty;
  t.movePaperCash({ into: true, amount: 5000, rate: 1.25 });
  t.live.isLive = (id) => id === EUR;
  near(t.sizing(EUR, 100).qty, whole);
});

test('trader: a manual buy uses the euro cash, and its form speaks euro', () => {
  const t = make();
  assert.equal('currency' in t.manualPreview(EUR), false);
  assert.equal(t.getStatus(EUR).wallets, undefined);
  t.movePaperCash({ into: true, amount: 5000, rate: 1.25 });
  const p = t.manualPreview(EUR);
  assert.deepEqual([p.currency, p.cash], ['EUR', 4000]);
  assert.equal(t.manualPreview(USD).currency, 'USD');
  assert.throws(() => t.openPosition(EUR, { value: 4500, stopLossPct: 0.02 }), /Not enough cash: at most .* EUR/);
  assert.equal(t.openPosition(EUR, { value: 1000, stopLossPct: 0.02 }).wallet, 'EUR');
  assert.equal(t.executor.cash, 5000);
  near(t.groupExposure('crypto').value, 1250);
  const [usd, eur] = t.getStatus(EUR).wallets;
  assert.deepEqual([usd.ccy, eur.ccy, usd.cash], ['USD', 'EUR', 5000]);
});

// Kraken's fee: 0.26% of 1,000 € at the buy and of 1,100 € at the sale
// Kraken takes 0.80%: 8 euro on the 1000 euro buy, 8.80 on the 1100 euro sale
test('handle: paper trades come in account money, open euro positions carry their rate (daily summary, taxes)', () => {
  const t = make();
  t.movePaperCash({ into: true, amount: 5000, rate: 1.25 });
  t.openPosition(EUR, { value: 1000, stopLossPct: 0.02 });
  t.executor.lastPrices[EUR] = 110;
  const h = traderHandle(t);
  const acc = h.paperAccount();
  assert.equal(acc.positions[0].accountFx, 1.25);
  near(paperSalesNow(acc, 1).trades[0].pnl, (100 - 8 - 8.8) * 1.25);
  t.executor.close(EUR, 110);
  const sale = h.paperAccount().trades.at(-1);
  near(sale.pnl, (100 - 8 - 8.8) * 1.25);
  assert.equal(sale.costs.spread, null); // no quote in this test: not known, never 0
  assert.equal(sale.wallet, undefined);
});

/** Two cashes with a closed trade and an open position in each: euro bought at 100, sold at 110, bought again. */
const traded = () => {
  const ex = split(account());
  for (const [id, wallet] of [[EUR, 'EUR'], [USD, undefined]]) {
    ex.open(id, 100, { qty: 10, wallet });
    ex.close(id, 110);
    ex.open(id, 100, { qty: 5, wallet });
  }
  return ex;
};

test('reset of the euro cash: only its money, positions and trades; the profit left is the dollar one', () => {
  const ex = traded();
  const dollars = JSON.stringify([ex.cash, ex.positions[USD], ex.trades.filter((t) => !t.wallet)]);
  const dollarProfit = ex.equityOf(null) - 5000;
  assert.equal(resetCash(ex, 'EUR', 2000), 1);
  assert.equal(JSON.stringify([ex.cash, ex.positions[USD], ex.trades]), dollars);
  assert.equal(ex.positions[EUR], undefined);
  assert.equal(ex.wallet.cash, 2000);
  near(ex.getEquity() - ex.startingEquity, dollarProfit);
  assert.equal(ex.configuredStart, 10000, 'a restart does not take it for a new account');
});

test('reset of the dollar cash: the euro one keeps everything', () => {
  const ex = traded();
  const euros = JSON.stringify([ex.wallet.cash, ex.positions[EUR], ex.trades.filter((t) => t.wallet)]);
  const euroProfit = (ex.equityOf('EUR') - 4000) * 1.25;
  assert.equal(resetCash(ex, null, 3000), 1);
  assert.equal(JSON.stringify([ex.wallet.cash, ex.positions[EUR], ex.trades]), euros);
  assert.equal(ex.cash, 3000);
  near(ex.getEquity() - ex.startingEquity, euroProfit);
});

test('reset of one cash after a statistics reset: the same later trades still count', () => {
  const ex = traded();
  ex.resetStats(1);
  ex.close(USD, 120);
  ex.close(EUR, 120);
  resetCash(ex, 'EUR', 2000);
  assert.equal(ex.getStats().totalTrades, 1);
  assert.equal(ex.getStats().closedTrades, 1);
});

test('reset of both cashes: exactly the two amounts, in their own money', () => {
  const ex = traded();
  resetBothCashes(ex, 3000, 1000);
  assert.deepEqual([ex.cash, ex.wallet.cash, ex.openCount(), ex.trades.length], [3000, 1000, 0, 0]);
  near(ex.startingEquity, 4250);
  near(ex.wallet.share, 1250 / 4250);
});

test('trader: resetting one cash keeps the other, the loss percentages, the halt and real money', () => {
  const t = make();
  t.movePaperCash({ into: true, amount: 5000, rate: 1.25 });
  t.openPosition(EUR, { value: 1000, stopLossPct: 0.02 });
  t.openPosition(USD, { value: 1000, stopLossPct: 0.02 });
  t.state[EUR].reentryBlocked = t.state[USD].reentryBlocked = 'buy';
  t.pending.set('e', { id: 'e', symbol: EUR }).set('d', { id: 'd', symbol: USD }).set('real', { id: 'real', symbol: EUR, live: true });
  t.risk.peakEquity = t.executor.getEquity() * 1.1;
  t.risk.halt('manual', 'test');
  const drop = t.executor.getEquity() / t.risk.peakEquity;
  const live = JSON.stringify(t.live.snapshot());
  assert.equal(t.resetPaperCash({ EUR: 500 }).closed, 1);
  assert.deepEqual([t.executor.wallet.cash, !!t.executor.positions[USD], !!t.executor.positions[EUR]], [500, true, false]);
  near(t.executor.getEquity() / t.risk.peakEquity, drop);
  assert.equal(t.risk.halted, true);
  assert.deepEqual([t.state[EUR].reentryBlocked, t.state[USD].reentryBlocked], [false, 'buy']);
  assert.deepEqual([...t.pending.keys()], ['d', 'real']);
  assert.equal(JSON.stringify(t.live.snapshot()), live);
});

test('trader: a wrong reset is refused and changes nothing', () => {
  const t = make();
  const one = JSON.stringify(t.executor.snapshot());
  for (const rate of [undefined, null, 0, NaN]) assert.throws(() => t.resetPaperCash({ EUR: 100 }, { rate }), /No exchange rate/);
  assert.equal(JSON.stringify(t.executor.snapshot()), one);
  t.movePaperCash({ into: true, amount: 5000, rate: 1.25 });
  const before = JSON.stringify(t.executor.snapshot());
  for (const bad of [undefined, {}, 'EUR', { GBP: 100 }, { EUR: 0 }, { EUR: '500' }, { USD: 100, EUR: -1 }]) assert.throws(() => t.resetPaperCash(bad), JSON.stringify(bad));
  assert.equal(JSON.stringify(t.executor.snapshot()), before);
});

test('trader, one cash: a euro amount opens the euro cash, the dollars keep everything', () => {
  const t = make();
  t.openPosition(USD, { value: 1000, stopLossPct: 0.02 });
  const profit = t.executor.getEquity() - 10000;
  const dollars = JSON.stringify([t.executor.cash, t.executor.positions, t.executor.trades]);
  assert.equal(t.resetPaperCash({ EUR: 4000 }, { rate: 1.25 }).closed, 0);
  assert.equal(JSON.stringify([t.executor.cash, t.executor.positions, t.executor.trades]), dollars);
  assert.deepEqual([t.executor.wallet.ccy, t.executor.wallet.cash, t.executor.wallet.rate], ['EUR', 4000, 1.25]);
  near(t.executor.getEquity() - t.executor.startingEquity, profit);
  assert.equal(t.openPosition(EUR, { value: 500, stopLossPct: 0.02 }).wallet, 'EUR');
});

test('trader, one cash: both amounts = a fresh account with two cashes; dollars alone = a fresh one with one cash', () => {
  const t = make();
  t.openPosition(USD, { value: 1000, stopLossPct: 0.02 });
  assert.equal(t.resetPaperCash({ USD: 3000, EUR: 2000 }, { rate: 1.25 }).closed, 1);
  assert.deepEqual([t.executor.cash, t.executor.wallet.cash, t.executor.startingEquity], [3000, 2000, 5500]);
  const u = make();
  u.resetPaperCash({ USD: 3000 });
  assert.deepEqual([u.executor.cash, u.executor.wallet, u.executor.startingEquity], [3000, null, 3000]);
});
