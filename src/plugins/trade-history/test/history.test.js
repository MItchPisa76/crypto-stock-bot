// The prices behind a closed trade's chart: memory first, then the exchange, a note when neither has them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHistory, parseQuery, windowFor } from '../history.js';

const MIN = 60_000;
const handle = (memory, { demo = false } = {}) => ({
  demo: () => demo,
  assetState: (id) => (id === 'binance:BTC/USDT' ? { asset: { id }, timeframe: '5m' } : null),
  priceHistory: (id, since) => memory.filter((p) => p.t >= since),
});
const memory = Array.from({ length: 100 }, (_, i) => ({ t: 1000 * MIN + i * 5 * MIN, price: 100 + i }));

test('trade history: the query needs an id and open <= close', () => {
  assert.deepEqual(parseQuery({ id: 'a:B', from: '5', to: '9' }), { id: 'a:B', from: 5, to: 9 });
  assert.equal(parseQuery({ id: 'a:B', from: 9, to: 5 }), null);
  assert.equal(parseQuery({ from: 1, to: 2 }), null);
  assert.equal(parseQuery({ id: 'a:B', from: 'x', to: 2 }), null);
});

test('trade history: the candle size grows with the trade, a margin each side', () => {
  const short = windowFor(0, 60 * MIN, '5m');
  assert.equal(short.timeframe, '5m');
  assert.equal(short.start, -25 * MIN); // 5 candles before
  const long = windowFor(0, 7 * 24 * 60 * MIN, '5m'); // a week
  assert.equal(long.timeframe, '1h');
  assert.ok(long.limit <= 302);
  assert.equal(windowFor(0, 30 * 24 * 60 * MIN, '5m').timeframe, '1d'); // a month
  assert.equal(windowFor(0, MIN, '1h').timeframe, '1h'); // never smaller than the asset's own
});

test('trade history: memory when it covers the open, no exchange call', async () => {
  let calls = 0;
  const get = makeHistory(async () => { calls++; return []; });
  const from = 1000 * MIN + 50 * 5 * MIN;
  const r = await get(handle(memory), { id: 'binance:BTC/USDT', from, to: from + 20 * 5 * MIN });
  assert.equal(r.source, 'memory');
  assert.equal(calls, 0);
  assert.ok(r.points[0].t < from && r.points.at(-1).t > from + 20 * 5 * MIN);
});

test('trade history: older trades read from the exchange, once (kept)', async () => {
  const asked = [];
  const get = makeHistory(async (asset, tf, o) => {
    asked.push([asset.id, tf, o.since]);
    return [{ timestamp: o.since, close: 5 }, { timestamp: o.since + 5 * MIN, close: 6 }, { timestamp: o.since + 1e12, close: 7 }];
  });
  const q = { id: 'binance:BTC/USDT', from: 10 * MIN, to: 40 * MIN };
  const r = await get(handle(memory), q);
  assert.equal(r.source, 'exchange');
  assert.deepEqual(r.points.map((p) => p.price), [5, 6]); // past the window = dropped
  await get(handle(memory), q);
  assert.equal(asked.length, 1);
});

test('trade history: an exchange error or the demo gives memory with a note; unknown asset a note', async () => {
  const get = makeHistory(async () => { throw new Error('timeout'); });
  const q = { id: 'binance:BTC/USDT', from: 10 * MIN, to: 40 * MIN };
  const r = await get(handle(memory), q);
  assert.match(r.note, /timeout/);
  assert.equal(r.points.length, 0);
  const d = await makeHistory(async () => assert.fail('no network in demo'))(handle(memory, { demo: true }), q);
  assert.match(d.note, /no longer keeps/);
  assert.match((await get(handle(memory), { ...q, id: 'x:Y' })).note, /no longer watches/);
});
