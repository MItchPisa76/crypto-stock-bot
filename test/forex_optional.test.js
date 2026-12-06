import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const store = path.join(os.tmpdir(), `assets-fxopt-${process.pid}.json`);
process.env.ASSET_STORE = store;
delete process.env.OANDA_API_TOKEN;
delete process.env.FOREX_ENABLED;
delete process.env.DEMO;

const { default: config } = await import('../src/config.js');
const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');

test('forex is optional: off without OANDA_API_TOKEN, saved pairs are kept but not loaded, adding one explains why', async () => {
  assert.equal(config.forex.enabled, false);
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT', 'oanda:EUR/USD']), demo: false, persist: false, stateFile: path.join(os.tmpdir(), `st-fx-${process.pid}.json`) });
  assert.deepEqual(t.symbols, ['binance:BTC/USDT']);
  assert.deepEqual(t.parked.map(a => a.id), ['oanda:EUR/USD']);
  await assert.rejects(t.addAsset('oanda:GBP/USD'), /Forex is off: add OANDA_API_TOKEN/);
  await t.addAsset('kraken:SOL/USD');
  const saved = JSON.parse(fs.readFileSync(store, 'utf8')).assets;
  assert.deepEqual(saved, ['binance:BTC/USDT', 'kraken:SOL/USD', 'oanda:EUR/USD'], 'the parked pair stays in the saved list');
  fs.rmSync(store, { force: true });

  const demo = new Trader({ assets: parseAssets(['oanda:EUR/USD']), demo: true });
  assert.deepEqual(demo.symbols, ['oanda:EUR/USD'], 'demo mode always has forex');
});
