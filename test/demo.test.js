import test from 'node:test';
import assert from 'node:assert/strict';
import Trader from '../src/trader.js';
import { parseAssets } from '../src/assets.js';
import { DemoMarket } from '../src/feeds/demoFeed.js';
import { updateSettings } from '../src/settings.js';

test('demo market is deterministic per asset and ends before now', () => {
  const a = parseAssets(['binance:BTC/USDT'])[0];
  const h1 = new DemoMarket(a).history(50, '5m');
  const h2 = new DemoMarket(a).history(50, '5m');
  assert.deepEqual(h1.map(c => c.close), h2.map(c => c.close));
  assert.ok(h1[h1.length - 1].timestamp < Date.now());
});

test('demo trader starts without network or keys, exposes status, and stops cleanly', async (ctx) => {
  updateSettings({ behavior: 'approve' });
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT', 'alpaca:AAPL']), demo: true });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const s = t.getStatus();
  assert.equal(s.running, true);
  assert.equal(s.demo, true);
  assert.equal(s.symbols.length, 2);
  assert.ok(s.priceHistory.length > 50);
  assert.ok(s.limits.maxDailyLossPct > 0);
  assert.ok(s.riskLimits.stopLossPct);
  t.stop();
  assert.equal(t.getStatus().running, false);
});

test('manual close and risk limit changes take effect', async (ctx) => {
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT']), demo: true });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  t.stop();
  const id = 'binance:BTC/USDT';
  t.executor.open(id, t.state[id].lastPrice, { qty: 0.01 });
  const trade = t.closePosition(id);
  assert.equal(trade.reason, 'manual');
  assert.throws(() => t.closePosition(id), /No open position/);
  updateSettings({ risk: { maxDailyLossPct: 0.07 } });
  t.handleCandle(id, { timestamp: t.state[id].lastTs + 300000, open: 1, high: 1, low: 1, close: 1 });
  assert.equal(t.risk.cfg.maxDailyLossPct, 0.07);
  updateSettings({ risk: { maxDailyLossPct: null } });
});
