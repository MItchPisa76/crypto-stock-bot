// The plugin's wiring: GET /api/taxes from the trader handle (real money; paper only when switched on),
// the status line, and the Taxes tab only where the api offers tabs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import register from '../index.js';
import { defaults, validate } from '../settings.js';

function fakeApi({ tabs = true } = {}) {
  const routes = {}; const status = {}; const tabList = []; let onTrader = null; let s = defaults();
  register({
    setting: () => () => s,
    onTrader: (fn) => { onTrader = fn; },
    route: (m, p, h) => { routes[`${m} ${p}`] = h; },
    status: (k, fn) => { status[k] = fn; },
    ...(tabs ? { tab: (t) => tabList.push(t) } : {}),
  });
  return { routes, status, tabList, give: (t) => onTrader(t), set: (patch) => { s = validate(patch, s); } };
}
const call = (handler, query) => new Promise((resolve) => {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(body) { resolve({ code: this.code, body }); } };
  handler({ query }, res);
});

const t = (s) => Date.parse(s);
const handle = {
  assets: () => [{ id: 'kraken:BTC/EUR', venue: 'kraken', symbol: 'BTC/EUR', type: 'crypto' }],
  realTrades: () => [
    { side: 'buy', symbol: 'kraken:BTC/EUR', price: 100, qty: 1, fee: 0, time: t('2026-03-01T10:00:00Z') },
    { side: 'sell', symbol: 'kraken:BTC/EUR', price: 200, qty: 1, fee: 0, time: t('2026-03-02T10:00:00Z') },
  ],
  paperAccount: () => ({ trades: [] }),
};

test('GET /api/taxes: the year of real trades, with the rules and the assets', async () => {
  const a = fakeApi();
  a.give(handle);
  const { code, body } = await call(a.routes['get /taxes'], { year: '2026' });
  assert.equal(code, 200);
  assert.equal(body.money, 'real');
  assert.ok(body.years.includes(2026));
  assert.equal(body.report.tax, 33);
  assert.equal(body.assets[0].id, 'kraken:BTC/EUR');
  assert.ok(body.rules.sources.crypto2026.url);
  assert.equal(a.status.taxItaly().year, new Date().getFullYear());
});

test('paper trades are refused until switched on', async () => {
  const a = fakeApi();
  a.give(handle);
  assert.equal((await call(a.routes['get /taxes'], { money: 'paper' })).code, 400);
  a.set({ includePaper: true });
  const { code, body } = await call(a.routes['get /taxes'], { money: 'paper' });
  assert.equal(code, 200);
  assert.equal(body.money, 'paper');
});

test('the Taxes tab only where the api has tabs (the backtester has none)', () => {
  assert.equal(fakeApi().tabList[0].id, 'taxes');
  assert.equal(fakeApi({ tabs: false }).tabList.length, 0);
});
