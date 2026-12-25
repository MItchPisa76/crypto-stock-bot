// A currency switched off (its plugin, src/currencies.js): its assets, positions, trades and paper money are gone from
// the bot, open real positions are still looked after, and everything comes back when it is on again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import config from '../src/config.js';
import PaperExecutor from '../src/executor/paper.js';
import { moveCash } from '../src/executor/wallet.js';
import { bringBack, putAway, shelfProblem } from '../src/executor/currencyShelf.js';
import { currencyOfAsset, withoutCurrency } from '../src/currencies.js';
import { currenciesOff, planPlugins } from '../src/core/plugins/discover.js';
import { PluginRegistry } from '../src/core/plugins/registry.js';
import { useAccountCurrency } from '../src/brokers/fx.js';
import { LiveDesk } from '../src/live/liveDesk.js';
import { Trader } from '../src/trader.js';
import { traderHandle } from '../src/core/traderHandle.js';
import { parseAsset } from '../src/assets.js';
import { quoteOf } from '../src/utils/money.js';

const EUR = 'kraken:BTC/EUR';
const EUR2 = 'kraken:ETH/EUR';
const USD = 'binance:BTC/USDT';
const GBP = 'kraken:BTC/GBP';
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
const quiet = { info() {}, warn() {}, error() {} };
const currencyOf = (id) => currencyOfAsset({ id });
const ask = (off, account = 'USD') => ({ off, account, name: off, currencyOf });

/** A dollar account with a euro cash (4000 € at 1.25), a closed and an open trade in each currency. */
function account() {
  const ex = new PaperExecutor(10000, { feePct: 0.001, slippagePct: 0, logger: quiet });
  moveCash(ex, { ccy: 'EUR', into: true, amount: 5000, rate: 1.25 });
  const trade = (id, wallet, at) => { ex.open(id, 100, { qty: 5, wallet, time: at }); ex.close(id, 110, 'signal', { time: at + 1 }); };
  trade(USD, null, 1); trade(EUR, 'EUR', 3); trade(USD, null, 5);
  ex.open(USD, 100, { qty: 10, time: 7 });
  ex.open(EUR, 100, { qty: 10, wallet: 'EUR', time: 8 });
  ex.lastPrices[USD] = 105; ex.lastPrices[EUR] = 108;
  return ex;
}
const facts = (ex) => ({ equity: ex.getEquity(), profit: ex.getEquity() - ex.startingEquity, cash: ex.cash, wallet: ex.wallet && { ...ex.wallet }, open: Object.keys(ex.positions).sort(), stats: ex.getStats() });
const sameFacts = (a, b) => {
  for (const k of ['equity', 'profit', 'cash']) near(a[k], b[k]);
  near(a.wallet.cash, b.wallet.cash);
  assert.deepEqual([a.wallet.ccy, a.wallet.rate, a.open, a.stats.totalTrades], [b.wallet.ccy, b.wallet.rate, b.open, b.stats.totalTrades]);
  near(a.stats.realizedPnl, b.stats.realizedPnl);
};

test('currencyOfAsset: stablecoins are dollars, a broker stock without a known currency is not guessed', () => {
  assert.deepEqual([USD, EUR, 'kraken:BTC/EURC', GBP, 'alpaca:AAPL'].map(currencyOf), ['USD', 'EUR', 'EUR', 'GBP', 'USD']);
  assert.equal(currencyOfAsset(parseAsset('saxo:NEVERSEEN:xetr')), null);
  assert.deepEqual(withoutCurrency([{ q: 'USDT' }, { q: 'EUR' }], 'USD', (r) => r.q), [{ q: 'EUR' }]);
  assert.equal(withoutCurrency([{ q: 'EUR' }], null, (r) => r.q).length, 1);
});

test('only a plugin the user switched off switches its currency off', () => {
  const p = (name, o = {}) => ({ name, needs: [], enabledByDefault: true, currency: null, ...o });
  const found = [p('eur', { currency: 'EUR' }), p('usd', { currency: 'USD', needs: ['missing'] }), p('other')];
  const { off } = planPlugins(found, { eur: false, other: false });
  assert.deepEqual(currenciesOff(found, off), ['EUR'], 'USD is only missing a plugin it needs');
});

test('the second currency goes: its cash, positions and trades leave, the profit of the rest is unchanged', () => {
  const ex = account();
  const full = facts(ex);
  const dollarProfit = ex.trades.filter((t) => t.symbol === USD && t.pnl).reduce((s, t) => s + t.pnl, 0) + 50 - ex.positions[USD].entryFee;
  putAway(ex, ask('EUR'));
  assert.equal(ex.wallet, null);
  assert.deepEqual(Object.keys(ex.positions), [USD]);
  assert.ok(ex.trades.every((t) => t.symbol === USD));
  near(ex.getEquity() - ex.startingEquity, dollarProfit);
  const saved = JSON.parse(JSON.stringify(ex.snapshot()));
  const again = new PaperExecutor(10000, { feePct: 0.001, slippagePct: 0, logger: quiet });
  again.restore(saved);
  bringBack(again);
  sameFacts(facts(again), full);
  assert.equal(again.shelf, null);
  assert.equal('shelf' in again.snapshot(), false);
});

test("the account's own currency goes: the second cash is the whole account, in its own money", () => {
  const ex = account();
  const full = facts(ex);
  const euroEquity = ex.equityOf('EUR');
  putAway(ex, ask('USD'));
  near(ex.getEquity(), euroEquity);
  assert.deepEqual([Object.keys(ex.positions), ex.positions[EUR].wallet, ex.wallet], [[EUR], undefined, null]);
  near(ex.getEquity() - ex.startingEquity, ex.trades.find((t) => t.pnl).pnl + 80 - ex.positions[EUR].entryFee);
  bringBack(ex);
  sameFacts(facts(ex), full);
});

test('trades made while a currency was away are kept in order, and a statistics reset still counts right', () => {
  const ex = account();
  ex.resetStats();
  const countedBefore = ex.getStats().totalTrades;
  putAway(ex, ask('EUR'));
  ex.close(USD, 120, 'signal', { time: 20 });
  bringBack(ex);
  assert.equal(ex.getStats().totalTrades, countedBefore + 1);
  assert.equal(ex.trades.at(-1).time, 20);
  assert.ok(ex.positions[EUR]);
});

test('ACCOUNT_CURRENCY changed to the currency that stayed: what comes back is the second cash', () => {
  const ex = account();
  const total = ex.getEquity(); // in dollars
  putAway(ex, ask('USD'));
  bringBack(ex, 'EUR');
  assert.deepEqual([ex.wallet.ccy, ex.positions[USD].wallet, ex.positions[EUR].wallet], ['USD', 'USD', undefined]);
  near(ex.getEquity(), total / 1.25);
});

test('shelfProblem: no money left, or a position that would both go and stay', () => {
  const one = new PaperExecutor(10000, { logger: quiet });
  assert.match(shelfProblem(one, ask('USD')), /only USD/);
  assert.equal(shelfProblem(one, ask('EUR')), null);
  const ex = account();
  assert.equal(shelfProblem(ex, ask('USD')), null);
  ex.open(GBP, 100, { qty: 1 });
  assert.match(shelfProblem(ex, ask('USD')), /BTC\/GBP/);
});

// ---------- the trader ----------

/** A trader on a temporary state file, with these currencies off. */
function bot(file, off = [], { live = null, assets = [USD, EUR, EUR2] } = {}) {
  const plugins = Object.assign(new PluginRegistry(), { currenciesOff: off });
  const ex = new PaperExecutor(10000, { feePct: 0.001, slippagePct: 0, logger: quiet });
  return new Trader({ assets: assets.map(parseAsset), executor: ex, persist: true, demo: false, stateFile: file, plugins, ...(live ? { live } : {}) });
}
const tempState = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccy-off-'));
  t.after(() => { fs.rmSync(dir, { recursive: true, force: true }); useAccountCurrency('USD'); });
  return path.join(dir, 'state.json');
};
/** The account of account(), saved by a first run. `live` = the live desk's snapshot to save with it. */
function firstRun(file, live) {
  const t = bot(file);
  t.executor.restore(account().snapshot());
  if (live) t.live.restore(live);
  t.risk.rebase(t.executor.getEquity());
  t.save();
  return t;
}
const said = (x, word) => JSON.stringify(x).includes(word);

test('off: nothing of the currency in the status, trades, assets or connections; on again: all back', (t) => {
  assert.equal(config.account.currency, 'USD');
  const file = tempState(t);
  const live = { assets: [EUR2], venues: ['kraken'], trades: [{ side: 'buy', symbol: EUR2, price: 1, qty: 1, time: 1, live: true }, { side: 'sell', symbol: EUR2, price: 1, qty: 1, pnl: 0, time: 2, live: true }] };
  const full = facts(firstRun(file, live).executor);

  const off = bot(file, ['EUR']);
  const s = off.getStatus();
  assert.deepEqual([s.currencyOff, s.wallets, s.symbols.map((x) => x.symbol)], ['EUR', undefined, [USD]]);
  assert.equal(said({ ...s, currencyOff: null }, '/EUR'), false);
  assert.equal(said(off.getTrades(), '/EUR'), false);
  assert.equal(said(traderHandle(off).realMoneySummary(), '/EUR'), false);
  assert.equal(traderHandle(off).realTrades().length, 2, 'the tax report keeps every real trade');
  assert.deepEqual([off.isHidden(EUR), off.isHidden(USD)], [true, false]);
  assert.equal(off.risk.getState().halted, false);
  near(off.risk.getState().peakEquity, off.executor.getEquity()); // the smaller account is not a loss
  off.save();

  const still = bot(file, ['EUR']); // a second start with it off changes nothing
  near(still.executor.getEquity(), off.executor.getEquity());
  still.save();

  const on = bot(file);
  assert.deepEqual(on.symbols, [USD, EUR, EUR2]);
  sameFacts(facts(on.executor), full);
  assert.equal(on.live.isLive(EUR2), true);
  assert.equal(on.getStatus().currencyOff, undefined);
});

test('off: the asset list on disk keeps the assets, and the chart is a separate file', (t) => {
  const file = tempState(t);
  firstRun(file);
  const off = bot(file, ['EUR']);
  assert.deepEqual(off.parked.map((a) => a.id), [EUR, EUR2]);
  assert.match(off.history.file, /state\.without-eur\.history\.json$/);
});

test('off: no new asset, paper cash or reset in that currency', async (t) => {
  const file = tempState(t);
  firstRun(file);
  const off = bot(file, ['EUR']);
  await assert.rejects(off.addAsset('kraken:SOL/EUR'), /EUR is switched off/);
  assert.throws(() => off.movePaperCash({ into: true, amount: 10, rate: 1.25 }), /EUR is switched off/);
  assert.throws(() => off.resetPaperCash({ EUR: 100 }, { rate: 1.25 }), /EUR is switched off/);
});

test('an open real position in the currency stays loaded and watched, without new buys', (t) => {
  const file = tempState(t);
  const pos = { symbol: EUR2, qty: 1, entry: 100, stop: 95, stopId: 's1', venue: 'kraken', live: true, openedAt: 1 };
  firstRun(file, { assets: [EUR2], venues: ['kraken'], positions: { [EUR2]: pos }, trades: [] });
  const off = bot(file, ['EUR']);
  assert.deepEqual(off.symbols, [USD, EUR2]);
  assert.deepEqual(off.live.getPosition(EUR2), pos);
  assert.ok(off.getStatus().positions.some((p) => p.symbol === EUR2), 'a real position is never hidden');
  off.state[EUR2].lastPrice = 100;
  assert.throws(() => off.openPosition(EUR2, { value: 100, stopLossPct: 0.05 }), /Assets in euro are switched off/);
  const on = bot(file);
  assert.match(on.currencyOffProblem('EUR'), /Close the real-money positions in euro first/);
});

test("the account's own currency off: the bot runs on the other cash", (t) => {
  const file = tempState(t);
  const full = facts(firstRun(file).executor);
  const off = bot(file, ['USD']);
  assert.equal(config.account.currency, 'EUR');
  assert.deepEqual(off.symbols, [EUR, EUR2]);
  assert.equal(quoteOf(EUR), 'EUR');
  assert.equal(said(off.getStatus().positions, 'USDT'), false);
  assert.match(off.accountLine(), /€/);
  off.save();
  useAccountCurrency('USD'); // a new process reads ACCOUNT_CURRENCY again
  sameFacts(facts(bot(file).executor), full);
});

test('when it cannot go, the currency stays on and the reason is kept for the Plugins tab', (t) => {
  const file = tempState(t);
  firstRun(file);
  const both = bot(file, ['EUR', 'USD']);
  assert.equal(both.currencyOff, null);
  assert.match(both.currencyNote.text, /cannot both be off/);
  assert.equal(both.symbols.length, 3);
  const only = bot(tempState(t), ['USD'], { assets: [USD] });
  assert.match(only.currencyNote.text, /Every asset in the list is in dollars/);
  assert.deepEqual(only.symbols, [USD]);
});

test('currencyOffProblem: what the switch on the Plugins tab answers', (t) => {
  const file = tempState(t);
  const on = firstRun(file);
  assert.equal(on.currencyOffProblem('EUR'), null);
  assert.equal(on.currencyOffProblem('USD'), null);
  assert.match(on.currencyOffProblem('EUR', ['USD']), /cannot both be off/);
  const off = bot(file, ['EUR']);
  assert.match(off.currencyOffProblem('USD'), /Restart the bot first/);
});
