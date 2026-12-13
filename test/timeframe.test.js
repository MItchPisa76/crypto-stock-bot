import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-tf-${process.pid}.json`);

const { default: Trader } = await import('../src/trader.js');
const { parseAsset, parseAssets, getAssetParams } = await import('../src/assets.js');
const { snapshotSettings, restoreSettings, setTimeframeOverride, getSettings } = await import('../src/settings.js');
const { timeframeToMs } = await import('../src/utils/time.js');

test('candle size: validated per asset type, wins over the config, and can be reset', () => {
  const a = parseAsset('kraken:ETH/USD');
  const configured = getAssetParams(a).timeframe;
  setTimeframeOverride(a, '15m');
  assert.equal(getAssetParams(a).timeframe, '15m');
  assert.throws(() => setTimeframeOverride(a, '7m'), /one of/);
  assert.throws(() => setTimeframeOverride(parseAsset('alpaca:AAPL'), '4h'), /one of/); // not offered for stocks
  setTimeframeOverride(a, null);
  assert.equal(getAssetParams(a).timeframe, configured);
  assert.ok(getSettings().timeframeOptions.forex.includes('4h'));
});

test('switching candles while running reloads history and keeps the open position', async (ctx) => {
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT', 'kraken:SOL/USD']), demo: true });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const id = 'binance:BTC/USDT';
  t.executor.open(id, t.state[id].lastPrice, { qty: 0.01, stopLossPct: 0.5 });

  assert.equal(await t.setTimeframe(id, '1h'), '1h');
  const st = t.state[id];
  assert.equal(st.timeframe, '1h');
  assert.equal(st.tfMs, timeframeToMs('1h'));
  const times = st.priceHistory.map(p => p.time);
  assert.ok(times.length > 10);
  assert.equal(times[1] - times[0], 3_600_000);
  assert.ok(st.feed, 'feed restarted');
  assert.ok(t.executor.getPosition(id), 'position kept');
  assert.equal(t.getStatus(id).timeframe, '1h');
  assert.ok(t.getStatus(id).timeframeOptions.includes('15m'));
  assert.equal(t.state['kraken:SOL/USD'].timeframe, getAssetParams(parseAsset('kraken:SOL/USD')).timeframe); // others untouched

  await assert.rejects(() => t.setTimeframe(id, '7m'), /one of/);
  assert.equal(t.state[id].timeframe, '1h');

  await t.setTimeframe(id, null); // back to the configured size
  assert.equal(t.state[id].timeframe, getAssetParams(parseAsset(id)).timeframe);
  t.stop();
});

test('a failed reload keeps the old candles', async (ctx) => {
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const id = 'binance:BTC/USDT';
  const before = t.state[id].timeframe;
  t.state[id].market.history = () => { throw new Error('exchange does not offer this size'); };
  await assert.rejects(() => t.setTimeframe(id, '4h'), /Could not switch .* exchange does not offer/);
  assert.equal(t.state[id].timeframe, before);
  assert.equal(getAssetParams(parseAsset(id)).timeframe, before);
  assert.ok(t.state[id].feed, 'old feed restarted');
  t.stop();
});

test('the chosen candle size is saved with the settings', () => {
  const a = parseAsset('bybit:ETH/USDT');
  setTimeframeOverride(a, '30m');
  const saved = snapshotSettings();
  setTimeframeOverride(a, null);
  restoreSettings(saved);
  assert.equal(getAssetParams(a).timeframe, '30m');
  setTimeframeOverride(a, null);
});
