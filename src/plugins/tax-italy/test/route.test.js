// The plugin's wiring: GET /api/taxes from the trader handle (real money; paper only when switched on),
// the status line, and the Taxes tab only where the api offers tabs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import register from '../index.js';
import { defaults, validate } from '../settings.js';
import { RateBook } from '../rateBook.js';
import { PriceBook } from '../prices.js';
import fs from 'node:fs';

const noFetch = () => { throw new Error('no download expected'); };

function fakeApi({ tabs = true, demo = false, book = new RateBook({ file: null, fetch: noFetch }), priceBook = new PriceBook({ file: null, fetchCandles: noFetch }) } = {}) {
  const routes = {}; const status = {}; const tabList = []; let onTrader = null; let s = defaults();
  register({
    config: { demo },
    setting: () => () => s,
    onTrader: (fn) => { onTrader = fn; },
    route: (m, p, h) => { routes[`${m} ${p}`] = h; },
    status: (k, fn) => { status[k] = fn; },
    ...(tabs ? { tab: (t) => tabList.push(t) } : {}),
  }, { book, priceBook });
  return { routes, status, tabList, give: (t) => onTrader(t), set: (patch) => { s = validate(patch, s); } };
}
const call = (handler, query) => new Promise((resolve) => {
  const res = {
    code: 200, headers: {},
    status(c) { this.code = c; return this; },
    set(k, v) { this.headers[k] = v; return this; },
    json(body) { resolve({ code: this.code, body }); },
    send(text) { resolve({ code: this.code, text, headers: this.headers }); },
  };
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

test('year-end duties: a crypto still held waits for its 31 December price, then pays IVCA; CSV export', async () => {
  const candles = [];
  const priceBook = new PriceBook({ file: null, now: () => Date.parse('2026-12-19T12:00:00Z'), fetchCandles: async () => candles });
  const a = fakeApi({ priceBook });
  a.set({ holdings: [{ kind: 'account', year: 2025, label: 'Bank "A"', startValue: 1, endValue: 1, days: 365, averageBalance: 6000 }] });
  a.give({
    assets: () => [{ id: 'kraken:BTC/EUR', venue: 'kraken', symbol: 'BTC/EUR', type: 'crypto' }],
    assetState: () => ({ lastPrice: 300 }),
    realTrades: () => [{ side: 'buy', symbol: 'kraken:BTC/EUR', price: 100, qty: 1, fee: 0, time: t('2025-07-02T10:00:00Z') }],
    paperAccount: () => ({ trades: [] }),
  });
  await new Promise((done) => setTimeout(done, 20)); // the start's download finds no candle yet
  let r = await call(a.routes['get /taxes'], { year: '2025' });
  assert.match(r.body.duties.excluded[0].why, /no price for 2025-12-31/);
  assert.equal(r.body.duties.total, 34.2, 'the account entered by hand');
  candles.push({ timestamp: Date.parse('2025-12-31T00:00:00Z'), close: 200 });
  const fresh = fakeApi({ priceBook: new PriceBook({ file: null, now: () => Date.parse('2026-12-19T12:00:00Z'), fetchCandles: async () => candles }) });
  fresh.give({
    assets: () => [{ id: 'kraken:BTC/EUR', venue: 'kraken', symbol: 'BTC/EUR', type: 'crypto' }],
    assetState: () => ({ lastPrice: 300 }),
    realTrades: () => [{ side: 'buy', symbol: 'kraken:BTC/EUR', price: 100, qty: 1, fee: 0, time: t('2025-07-02T10:00:00Z') }],
    paperAccount: () => ({ trades: [] }),
  });
  await call(fresh.routes['post /taxes/rates'], {});
  r = await call(fresh.routes['get /taxes'], { year: '2025' });
  const [line] = r.body.duties.lines;
  assert.equal(line.endValue, 200);
  assert.equal(line.days, 183);
  assert.equal(line.amount, 0.2); // 200 x 0.2% x 183 / 365
  assert.equal(r.body.duties.ivca, 0.2);
  assert.ok(r.body.rules.foreignTax.length);
  const now = await call(fresh.routes['get /taxes'], { year: '2026' });
  assert.equal(now.body.duties.lines[0].estimate, true);
  assert.equal(now.body.duties.lines[0].endValue, 300);

  const csv = await call(a.routes['get /taxes/export'], { year: '2025', part: 'holdings' });
  assert.match(csv.headers['Content-Disposition'], /taxes-2025-holdings\.csv/);
  assert.ok(csv.text.startsWith('\ufeffsource;holding;'));
  assert.match(csv.text, /entered by hand;"Bank ""A""";1;1;/);
  const trades = await call(a.routes['get /taxes/export'], { year: '2025' });
  assert.match(trades.text, /^\ufeffasset;category;/);
  assert.equal((await call(a.routes['get /taxes/export'], { part: 'holdings', money: 'paper' })).code, 400);
});

test('GET /api/taxes: profit after tax, each sale\'s share, and the open position as if sold now', async () => {
  const a = fakeApi();
  const now = new Date();
  const y = now.getUTCFullYear();
  const day = (m, d) => Date.UTC(y, m, d, 10);
  a.give({
    assets: () => [{ id: 'kraken:BTC/EUR', venue: 'kraken', symbol: 'BTC/EUR', type: 'crypto' }],
    assetState: () => ({ lastPrice: 150 }),
    realTrades: () => [
      { side: 'buy', symbol: 'kraken:BTC/EUR', price: 100, qty: 1, fee: 0, time: day(0, 2) },
      { side: 'sell', symbol: 'kraken:BTC/EUR', price: 200, qty: 1, fee: 0, time: day(0, 3) },
      { side: 'buy', symbol: 'kraken:BTC/EUR', price: 100, qty: 1, fee: 1, time: day(0, 4) },
    ],
    paperAccount: () => ({ trades: [] }),
  });
  const { body } = await call(a.routes['get /taxes'], {});
  const rate = body.report.baskets[0].rate;
  assert.equal(body.afterTax.year.profit, 100);
  assert.equal(body.afterTax.year.incomeTax, rate);
  assert.equal(body.afterTax.year.afterTax, 100 - rate - body.afterTax.year.duties);
  assert.equal(body.afterTax.sales[0].taxShare, rate);
  const open = body.afterTax.open;
  assert.equal(open.positions.length, 1);
  assert.equal(open.gain, 47.5); // 150 - 1.5 sell fee - (100 + 1)
  assert.equal(open.extraTax, Math.round(47.5 * rate) / 100);
  assert.equal(a.status.taxItaly().afterTax, body.afterTax.year.afterTax);
  const csv = await call(a.routes['get /taxes/export'], {});
  assert.match(csv.text.split('\r\n')[0], /;tax share in euro;after tax in euro$/);
  const past = await call(a.routes['get /taxes'], { year: String(y - 1) });
  assert.equal(past.body.afterTax.open, null, 'only the running year has an estimate');
});

test('an open dollar position: its estimate asks for the rates it needs (buy day and today)', async () => {
  const asked = [];
  const csv = fs.readFileSync(new URL('./fixtures/ecb-usd-gbp.csv', import.meta.url), 'utf8');
  const fetch = async (url) => { asked.push(url); return { status: 200, ok: true, text: async () => csv }; };
  const a = fakeApi({ book: new RateBook({ file: null, fetch }) });
  a.give({
    assets: () => [{ id: 'alpaca:AAPL', venue: 'alpaca', symbol: 'AAPL', type: 'stock' }],
    assetState: () => ({ lastPrice: 120 }),
    realTrades: () => [{ side: 'buy', symbol: 'alpaca:AAPL', price: 100, qty: 1, fee: 0, time: Date.now() - 3 * 86_400_000 }],
    paperAccount: () => ({ trades: [] }),
  });
  await call(a.routes['post /taxes/rates'], {});
  assert.ok(asked.some((u) => /USD/.test(u)), 'the dollar rates were asked for');
});

test('an open paper position in a dollar account: its estimate asks for the rate of today', async () => {
  const asked = [];
  const csv = fs.readFileSync(new URL('./fixtures/ecb-usd-gbp.csv', import.meta.url), 'utf8');
  const fetch = async (url) => { asked.push(url); return { status: 200, ok: true, text: async () => csv }; };
  const a = fakeApi({ book: new RateBook({ file: null, fetch }) });
  a.set({ includePaper: true });
  a.give({
    assets: () => [{ id: 'kraken:BTC/USD', venue: 'kraken', symbol: 'BTC/USD', type: 'crypto' }],
    realTrades: () => [],
    paperAccount: () => ({ trades: [], positions: [{ symbol: 'kraken:BTC/USD', qty: 1, entry: 100, entryFee: 0, feePct: 0 }], lastPrices: { 'kraken:BTC/USD': 120 } }),
  });
  await call(a.routes['post /taxes/rates'], {});
  assert.ok(asked.some((u) => /USD/.test(u)), 'the dollar rates were asked for');
});

test('the panel under the strategy comparison, only where the api has panels', () => {
  const panels = [];
  register({ config: {}, setting: () => () => defaults(), onTrader: () => {}, route: () => {}, status: () => {}, panel: (p) => panels.push(p) }, { book: new RateBook({ file: null, fetch: noFetch }), priceBook: new PriceBook({ file: null, fetchCandles: noFetch }) });
  assert.deepEqual(panels, [{ id: 'backtest-result', label: 'After Italian tax' }]);
  assert.doesNotThrow(() => fakeApi(), 'no panel in the api: nothing registered');
});
