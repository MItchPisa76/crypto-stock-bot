// The plugin's wiring: GET /api/taxes from the trader handle (real money; paper only when switched on),
// the status line, and the Taxes tab only where the api offers tabs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import register from '../index.js';
import { defaults, validate } from '../settings.js';
import { RateBook } from '../rateBook.js';
import fs from 'node:fs';

const noFetch = () => { throw new Error('no download expected'); };

function fakeApi({ tabs = true, demo = false, book = new RateBook({ file: null, fetch: noFetch }) } = {}) {
  const routes = {}; const status = {}; const tabList = []; let onTrader = null; let s = defaults();
  register({
    config: { demo },
    setting: () => () => s,
    onTrader: (fn) => { onTrader = fn; },
    route: (m, p, h) => { routes[`${m} ${p}`] = h; },
    status: (k, fn) => { status[k] = fn; },
    ...(tabs ? { tab: (t) => tabList.push(t) } : {}),
  }, { book });
  return { routes, status, tabList, give: (t) => onTrader(t), set: (patch) => { s = validate(patch, s); } };
}
const call = (handler, query) => new Promise((resolve) => {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(body) { resolve({ code: this.code, body }); } };
  Promise.resolve(handler({ query }, res));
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

test('a dollar trade: waits for its ECB rates, then counted at them; POST /api/taxes/rates downloads now', async () => {
  const csv = fs.readFileSync(new URL('./fixtures/ecb-usd-gbp.csv', import.meta.url), 'utf8');
  const asked = [];
  const fetch = async (url) => { asked.push(url); return { status: 200, ok: true, text: async () => csv }; };
  const book = new RateBook({ file: null, fetch, now: () => Date.parse('2026-04-08T12:00:00Z') });
  const a = fakeApi({ book });
  a.set({ downloadRates: false });
  a.give({
    assets: () => [{ id: 'alpaca:AAPL', venue: 'alpaca', symbol: 'AAPL', type: 'stock' }],
    realTrades: () => [
      { side: 'buy', symbol: 'alpaca:AAPL', price: 100, qty: 1, fee: 0, time: t('2026-03-27T15:00:00Z') },
      { side: 'sell', symbol: 'alpaca:AAPL', price: 100, qty: 1, fee: 0, time: t('2026-04-04T15:00:00Z') },
    ],
    paperAccount: () => ({ trades: [] }),
  });
  let r = await call(a.routes['get /taxes'], { year: '2026' });
  assert.match(r.body.report.excluded[0].why || r.body.report.excluded[0].missing, /no USD to euro rate/);
  assert.match(r.body.exchangeRates.off, /off in the plugin's Settings/);
  assert.equal((await call(a.routes['post /taxes/rates'], {})).code, 400);
  assert.equal(asked.length, 0);
  a.set({ downloadRates: true });
  const up = await call(a.routes['post /taxes/rates'], {});
  assert.equal(up.code, 200);
  assert.equal(up.body.updated, true);
  r = await call(a.routes['get /taxes'], { year: '2026' });
  const [lot] = r.body.report.lots;
  assert.deepEqual(lot.sellRate, { rate: 1, day: '2026-04-02', asked: '2026-04-04' });
  assert.deepEqual(lot.buyRate, { rate: 0.8, day: '2026-03-27', asked: '2026-03-27' });
  assert.ok(Math.abs(lot.gainEur - 20) < 1e-9);
  assert.equal(r.body.exchangeRates.off, null);
  assert.equal(asked.length, 1);
});

test('demo mode: no download', async () => {
  const a = fakeApi({ demo: true });
  a.give(handle);
  const r = await call(a.routes['post /taxes/rates'], {});
  assert.equal(r.code, 400);
  assert.match(r.body.error, /Demo mode/);
});

test('GET /api/taxes: losses of earlier years and earlier returns reduce this year (real money only)', async () => {
  const a = fakeApi();
  a.set({ includePaper: true, earlierLosses: [{ basket: 'crypto', year: 2025, amount: 40 }] });
  a.give(handle); // a crypto gain of 100 € in 2026
  const { body } = await call(a.routes['get /taxes'], { year: '2026' });
  const crypto = body.report.baskets.find((b) => b.id === 'crypto');
  assert.deepEqual(crypto.used, [{ from: 2025, amount: 40 }]);
  assert.equal(crypto.taxable, 60);
  assert.equal(body.report.tax, 19.8);
  assert.equal(a.status.taxItaly().tax !== undefined, true);
});
