import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-plumbing-${process.pid}.json`);

const { registerVenue, unregisterVenue } = await import('../src/brokers/registry.js');
const { assertBroker, assertVenue, TRADING_METHODS } = await import('../src/brokers/interface.js');
const { RateGate, toNum, cleanBars, wholeShares, TtlCache } = await import('../src/brokers/util.js');
const { setFxRate, fxRate, fxForAsset, clearFxRates } = await import('../src/brokers/fx.js');
const { parseAsset, parseAssets, getAssetParams } = await import('../src/assets.js');
const { quoteOf, usd } = await import('../src/utils/money.js');
const { commissionFee } = await import('../src/fees.js');
const { fetchClosedCandles } = await import('../src/exchange/data.js');
const { default: PaperExecutor } = await import('../src/executor/paper.js');
const { LiveDesk } = await import('../src/live/liveDesk.js');
const { default: Trader } = await import('../src/trader.js');

/** A broker venue with no network: ids "fake:SYM@EX/CUR". */
const calls = [];
const FAKE = {
  id: 'fake',
  name: 'Fake broker',
  type: 'stock',
  parse(rest) {
    const m = /^([A-Z0-9.]{1,12})(?:@([A-Z0-9]{2,8}))?(?:\/([A-Z]{3}))?$/i.exec(rest);
    if (!m) throw new Error('Fake ids look like fake:SAP@XETR/EUR');
    const symbol = m[1].toUpperCase();
    return { symbol, exchange: m[2]?.toUpperCase() || null, currency: m[3]?.toUpperCase() || null, key: rest.toUpperCase() };
  },
  async candles(asset, tf, opts) { calls.push(['candles', asset.id, tf, opts.limit]); return [{ timestamp: 0, open: 1, high: 1, low: 1, close: 1, volume: 1 }]; },
  async clock() { return { isOpen: true, nextOpen: null }; },
  async search() { return []; },
  async instrument() { return { currency: 'EUR' }; },
  fees: () => ({ pct: 0, commission: { pct: 0.0005, min: 1.25 }, fxPct: 0.0002, source: 'model' }),
  liveKeys: () => ({ ok: false, missing: ['FAKE_LIVE_ACCOUNT'], names: {} }),
  liveBroker: () => ({}),
  demo: { currency: 'EUR' },
};

test('venue registry: parsing, ids, currency and the interface checks', () => {
  registerVenue(FAKE);
  assert.doesNotThrow(() => assertVenue(FAKE));
  const a = parseAsset('fake:sap@xetr/eur');
  assert.deepEqual(a, { id: 'fake:SAP@XETR/EUR', venue: 'fake', symbol: 'SAP', type: 'stock', exchange: 'XETR', currency: 'EUR', wholeShares: true });
  assert.equal(quoteOf(a.id), 'EUR');
  assert.equal(parseAsset('fake:AAPL').currency, null);
  assert.throws(() => parseAsset('fake:not valid!'), /Fake ids look like/);
  assert.equal(parseAssets(['fake:SAP/EUR', 'FAKE:sap/eur']).length, 1);
  assert.equal(parseAsset('binance:BTC/USDT').currency, undefined); // legacy assets unchanged
  assert.throws(() => assertBroker({ check() {} }), /missing: buy/);
  assert.equal(TRADING_METHODS.includes('placeStop'), true);
});

test('fees: commission model, and the currency cost only for other currencies', () => {
  assert.equal(commissionFee(10, 100, { pct: 0.0005, min: 1.25 }), 1.25); // 0.50 -> minimum
  assert.equal(commissionFee(100, 100, { pct: 0.0005, min: 1.25 }), 5);
  assert.ok(Math.abs(commissionFee(200, 10, { perShare: 0.005, min: 1, maxPct: 0.01 }) - 1) < 1e-12);
  assert.ok(Math.abs(commissionFee(10, 1, { perShare: 0.005, min: 1, maxPct: 0.01 }) - 0.1) < 1e-12); // capped at 1% of value
  assert.equal(commissionFee(0, 100, { min: 1 }), 0);
  const eur = getAssetParams(parseAsset('fake:SAP/EUR')); // account is USD
  assert.equal(eur.risk.feePct, 0.0002);
  assert.equal(eur.fxFeePct, 0.0002);
  assert.deepEqual(eur.risk.commission, { pct: 0.0005, min: 1.25 });
  assert.equal(eur.risk.sellFees, null); // US regulatory fees only on dollar stocks
  const ownCash = getAssetParams(parseAsset('fake:SAP/EUR'), { ownCash: true }); // paid from a euro cash: nothing to convert
  assert.deepEqual([ownCash.risk.feePct, ownCash.fxFeePct], [0, 0]);
  assert.deepEqual(ownCash.risk.commission, eur.risk.commission);
  const usdStock = getAssetParams(parseAsset('fake:AAPL/USD'));
  assert.equal(usdStock.risk.feePct, 0);
  assert.ok(usdStock.risk.sellFees);
});

test('fx: rates from the broker only, inverse works, unusable values are refused', () => {
  clearFxRates();
  assert.equal(fxRate('EUR', 'EUR'), 1);
  assert.equal(fxRate('EUR', 'USD'), null);
  assert.equal(setFxRate('EUR', 'USD', 'abc'), false);
  assert.equal(setFxRate('EUR', 'USD', -1), false);
  assert.equal(setFxRate('EUR', 'USD', 1.08), true);
  assert.equal(fxRate('EUR', 'USD'), 1.08);
  assert.ok(Math.abs(fxRate('USD', 'EUR') - 1 / 1.08) < 1e-12);
  assert.equal(fxForAsset({ id: 'binance:BTC/EUR' }), 1); // legacy: no conversion
  assert.equal(fxForAsset({ id: 'fake:X', currency: null }), null); // unknown currency: refuse
  assert.equal(fxForAsset({ id: 'fake:X/EUR', currency: 'EUR' }), 1.08);
});

test('data routing: broker venues fetch their own candles', async () => {
  calls.length = 0;
  await fetchClosedCandles(parseAsset('fake:SAP/EUR'), '5m', { limit: 7, includeForming: true });
  assert.deepEqual(calls[0], ['candles', 'fake:SAP/EUR', '5m', 7]);
});

test('paper account: prices in the instrument currency, money in the account currency', () => {
  const ex = new PaperExecutor(10_000, { feePct: 0, slippagePct: 0 });
  let rate = 1.1; // 1 EUR = 1.10 USD
  ex.fxOf = () => rate;
  const pos = ex.open('fake:SAP/EUR', 100, { qty: 10, fx: 1.1, ccy: 'USD', commission: { pct: 0, min: 2 }, wholeShares: true });
  assert.equal(pos.qty, 10);
  assert.ok(Math.abs(ex.cash - (10_000 - 1100 - 2.2)) < 1e-9); // 1,000 EUR of shares + 2 EUR commission, in dollars
  ex.lastPrices['fake:SAP/EUR'] = 110;
  assert.ok(Math.abs(ex.getEquity() - (10_000 - 2.2 + 10 * (110 * 1.1 - 100 * 1.1))) < 1e-9);
  rate = 1.0; // the euro falls: the position loses in dollars even at the same price
  ex.lastPrices['fake:SAP/EUR'] = 100;
  assert.ok(ex.getEquity() < 10_000 - 100);
  const t = ex.close('fake:SAP/EUR', 100);
  assert.ok(Math.abs(t.pnl - (10 * (100 * 1.0 - 100 * 1.1) - 2 - 2.2)) < 1e-9);
  assert.equal(t.ccy, 'USD');

  const whole = new PaperExecutor(1000, { feePct: 0, slippagePct: 0 });
  assert.equal(whole.open('x', 300, { qty: 3.9, wholeShares: true, commission: { min: 5 } }).qty, 3); // 3 x 300 + 5 fits, 4 does not
  const none = new PaperExecutor(100, { feePct: 0, slippagePct: 0 });
  assert.equal(none.open('x', 300, { qty: 1, wholeShares: true }), null);
  const legacy = new PaperExecutor(1000, { feePct: 0.001, slippagePct: 0 });
  const p = legacy.open('binance:BTC/USDT', 100, { qty: 1 });
  assert.equal(p.fx, 1);
  assert.ok(Math.abs(legacy.cash - (1000 - 100 - 0.1)) < 1e-9);
});

test('trader: broker stock in another currency is sized in whole shares at the broker rate', async (ctx) => {
  clearFxRates();
  const t = new Trader({ assets: parseAssets(['fake:SAP']), demo: true });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const id = 'fake:SAP';
  assert.equal(t.state[id].asset.currency, 'EUR'); // from the instrument lookup (demo value)
  assert.ok(Math.abs(fxRate('EUR', 'USD') - 1 / 0.92) < 1e-9);
  t.live.opts.maxOrder = 1e6; // this test is about whole shares and the rate, not the most-per-buy cap (test/order_cap.test.js)
  const s = t.sizing(id, t.state[id].lastPrice);
  assert.ok(Number.isInteger(s.qty) && s.qty > 0);
  const pos = t.openPosition(id, { value: 1000, stopLossPct: 0.05 });
  assert.equal(pos.ccy, 'USD');
  assert.ok(Math.abs(pos.fx - 1 / 0.92) < 1e-9);
  assert.equal(pos.qty, Math.floor(pos.qty));
  assert.match(usd(1), /\$$/);
  t.executor.close(id, t.state[id].lastPrice);
  assert.equal(t.manualPreview(id).feePct, 0.0002, 'one cash: the conversion cost is paid');
  t.movePaperCash({ into: true, amount: 5000, rate: 1.25 });
  assert.equal(t.manualPreview(id).feePct, 0, 'bought from the euro cash: no conversion cost');
  t.live.isLive = () => true;
  assert.equal(t.paramsOf(id).risk.feePct, 0.0002, 'real money: the cost stays');
  t.stop();
  clearFxRates();
  t.state[id].asset.currency = 'GBP'; // no rate known: buys are refused, not assumed 1:1
  assert.equal(t.sizing(id, 100).qty, 0);
  assert.match(t.sizing(id, 100).limitedBy, /no GBP\/USD rate/);
});

test('LiveDesk: broker venues name their own missing keys and get the full market key', async () => {
  const seen = [];
  const broker = {
    async check() {}, async freeCash(m) { seen.push(['cash', m]); return 1000; }, async minCost() { return 100; },
    async buy(m, cost, price) { seen.push(['buy', m, cost]); const qty = wholeShares(cost, price); return { orderId: 'b1', qty, price, fee: 1 }; },
    async placeStop(m, qty, stop) { seen.push(['stop', m, qty]); return { orderId: 's1', expires: false }; },
  };
  const d = new LiveDesk({ opts: { enabled: true, sandbox: false, maxOrder: 450, maxDailyLoss: 25, maxPositions: 2 }, brokerFor: () => broker });
  assert.match(d.venueBlockedReason('fake'), /FAKE_LIVE_ACCOUNT/);
  d.venues.add('fake'); // as if the keys were there and the platform switched on
  d.assets.add('fake:SAP@XETR/EUR');
  const pos = await d.buy(parseAsset('fake:SAP@XETR/EUR'), 100, { wantCost: 10_000, stopLossPct: 0.05 });
  assert.deepEqual(seen.map(s => s[1]), ['SAP@XETR/EUR', 'SAP@XETR/EUR', 'SAP@XETR/EUR']);
  assert.equal(seen[1][2], 450); // LIVE_MAX_ORDER still caps it
  assert.equal(pos.qty, 4); // whole shares only
});

test('helpers: untrusted numbers, bars, the rate gate and the cache', async () => {
  assert.equal(toNum('12.5'), 12.5);
  assert.equal(toNum(' 3 '), 3);
  for (const bad of ['1e999x', 'abc', '', null, undefined, NaN, Infinity, {}, '0x10']) assert.equal(toNum(bad), null, String(bad));
  const bars = cleanBars([{ timestamp: 2, open: 1, high: 2, low: 1, close: 1 }, { timestamp: 1, open: 1, high: 1, low: 1, close: 1 }, { timestamp: 2, open: 1, high: 2, low: 1, close: 1 }, { timestamp: 3, open: -1, high: 1, low: 1, close: 1 }, { timestamp: 4, open: 1, high: 1, low: 2, close: 1 }]);
  assert.deepEqual(bars.map(b => b.timestamp), [1, 2]);

  let now = 0;
  const waits = [];
  const gate = new RateGate({ minMs: 1000, now: () => now, wait: async (ms) => { waits.push(ms); now += ms; } });
  await gate.run(() => 'a');
  await gate.run(() => 'b');
  gate.pause(5000);
  await gate.run(() => 'c');
  assert.deepEqual(waits, [1000, 5000]);
  await assert.rejects(() => gate.run(() => { throw new Error('x'); }), /x/);
  assert.equal(await gate.run(() => 'still works'), 'still works');

  let t = 0;
  const cache = new TtlCache(100, () => t);
  let n = 0;
  await cache.wrap('k', async () => ++n);
  await cache.wrap('k', async () => ++n);
  t = 200;
  await cache.wrap('k', async () => ++n);
  assert.equal(n, 2);
  unregisterVenue('fake');
});
