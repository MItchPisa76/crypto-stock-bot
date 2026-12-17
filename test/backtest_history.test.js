// The candle history for the comparison, the filter test and the bias study (src/backtest/history.js), in demo
// mode (made-up prices, no network): the asset's candle size, at least minTimeframe, or an exact `timeframe`.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DEMO = 'true';
const { compareCandles, MAX_COMPARE_CANDLES } = await import('../src/backtest/history.js');
const { parseAsset, getAssetParams } = await import('../src/assets.js');

const btc = parseAsset('binance:BTC/USDT');

test('the asset candle size, or at least minTimeframe; a demo warning', async () => {
  const w = [];
  const own = await compareCandles(btc, 30, w);
  assert.equal(own.timeframe, getAssetParams(btc).timeframe);
  assert.ok(w.some((x) => /Demo mode/.test(x)));
  const hourly = await compareCandles(btc, 30, [], '1h');
  assert.equal(hourly.timeframe, '1h');
  assert.equal(hourly.tf, 3_600_000);
  assert.ok(Math.abs(hourly.candles.length - 30 * 24) <= 1);
});

test('an exact timeframe wins over the asset and minTimeframe', async () => {
  const d = await compareCandles(btc, 400, [], '1h', { timeframe: '1d' });
  assert.equal(d.timeframe, '1d');
  assert.ok(d.candles.length >= 399 && d.candles.length <= 401);
  const t = d.candles.map((c) => c.timestamp);
  assert.ok(t.every((x, i) => i === 0 || x - t[i - 1] === 86_400_000), 'one candle a day, oldest first');
});

test('too few candles is a plain error; too many are cut to the newest, with a note', async () => {
  await assert.rejects(() => compareCandles(btc, 30, [], null, { timeframe: '1d' }), /need at least 200/);
  const w = [];
  const many = await compareCandles(btc, 1825, w, null, { timeframe: '1h' });
  assert.equal(many.candles.length, MAX_COMPARE_CANDLES);
  assert.ok(w.some((x) => /Only the latest/.test(x)));
});
