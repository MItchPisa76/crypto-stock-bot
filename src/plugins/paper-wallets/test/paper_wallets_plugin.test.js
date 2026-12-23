// paper-wallets: the routes that move paper money, the exchange rate it gives the core, and the dialog's helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import register, { PANEL } from '../index.js';
import { amountOf, dollarsPerEuro, partOf, wayOf } from '../ui/move.js';
import { recap } from '../ui/recap.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

function plugin({ currency = 'USD', wallets = null } = {}) {
  const routes = {}; const panels = []; const calls = []; let start;
  register({
    config: { demo: true, account: { currency } }, logger: { warn() {} },
    panel: (p) => panels.push(p), route: (m, p, fn) => { routes[`${m} ${p}`] = fn; }, onTrader: (fn) => { start = fn; },
  });
  const trader = {
    paperWallets: () => wallets, paperAccount: () => ({ stats: { cash: 1000 } }),
    movePaperCash: (o) => { if (o.amount > 1000) throw new Error('Not enough free cash'); calls.push(['move', o]); },
    closePaperWallet: (r) => calls.push(['close', r]), setPaperWalletRate: (r) => calls.push(['rate', r]),
  };
  const ask = async (key, body) => {
    const out = { code: 200 };
    await routes[key]({ body, query: {} }, { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } });
    return out;
  };
  return { ask, calls, panels, start: () => start(trader) };
}

test('routes: not ready before the trader; the view, a move and closing use the current rate', async () => {
  const p = plugin();
  assert.deepEqual(p.panels, [PANEL]);
  assert.equal((await p.ask('get /paper-wallets')).code, 503);
  const stop = p.start();
  const { body } = await p.ask('get /paper-wallets');
  assert.deepEqual([body.account, body.other, body.cash, body.wallets], ['USD', 'EUR', 1000, null]);
  near(body.rate, 1 / 0.92); // dollars for one euro (demo rate)
  assert.equal((await p.ask('post /paper-wallets/move', { into: true, amount: '500' })).code, 200);
  assert.deepEqual(p.calls[0], ['move', { into: true, amount: 500, rate: 1 / 0.92 }]);
  await p.ask('post /paper-wallets/close');
  assert.equal(p.calls[1][0], 'close');
  stop();
});

test('routes: a refused move answers 400 with the reason', async () => {
  const p = plugin();
  const stop = p.start();
  assert.match((await p.ask('post /paper-wallets/move', { into: true, amount: 5000 })).body.message, /Not enough/);
  assert.equal((await p.ask('post /paper-wallets/move', { amount: 5 })).code, 400);
  stop();
});

test('the rate is given to the core only while there are two cashes; a euro account gets euro per dollar', async () => {
  const one = plugin(); one.start()();
  const two = plugin({ currency: 'EUR', wallets: [{ ccy: 'EUR', cash: 1 }, { ccy: 'USD', cash: 1 }] }); two.start()();
  await new Promise((r) => { setImmediate(r); });
  assert.deepEqual(one.calls, []);
  assert.deepEqual(two.calls, [['rate', 0.92]]);
});

test('the dialog: amounts, the way, quick picks, the rate in words', () => {
  assert.deepEqual(['1 000,5', '20', '0', '-3', 'x', ''].map(amountOf), [1000.5, 20, null, null, null, null]);
  const view = { account: 'USD', other: 'EUR', rate: 1.25, cash: 1000, wallets: null };
  assert.deepEqual([wayOf(view, true).from, wayOf(view, true).free, wayOf(view, true).worth(100)], ['USD', 1000, 80]);
  const two = { ...view, wallets: [{ cash: 600 }, { cash: 320 }] };
  assert.deepEqual([wayOf(two, false).from, wayOf(two, false).free, wayOf(two, false).worth(100)], ['EUR', 320, 125]);
  assert.equal(partOf(100.019, 1), 100.01);
  assert.equal(dollarsPerEuro(view), 1.25);
  assert.equal(dollarsPerEuro({ account: 'EUR', rate: 0.8 }), 1.25);
});

test('recap', () => {
  assert.equal(recap({ status: {} }), 'One paper cash');
  assert.match(recap({ status: { wallets: [{ ccy: 'USD', cash: 5 }, { ccy: 'EUR', cash: 4 }] } }), /\$ and .*€/);
});
