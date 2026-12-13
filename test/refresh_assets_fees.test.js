import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-${process.pid}.json`);

const { default: Trader } = await import('../src/trader.js');
const { updateSettings, getSettings } = await import('../src/settings.js');
const { feeFor, feeSource, learnFee, clearLearnedFees } = await import('../src/fees.js');

test('fee order: exchange-reported beats the built-in table', () => {
  clearLearnedFees();
  const a = { id: 'kraken:BTC/USD', venue: 'kraken' };
  assert.equal(feeFor(a), 0.0026);
  assert.equal(feeSource(a), 'table');
  learnFee(a.id, 0.0016);
  assert.equal(feeFor(a), 0.0016);
  assert.equal(feeSource(a), 'exchange');
  assert.equal(feeFor({ id: 'x:Y/Z', venue: 'unknownex' }), 0.001);
  clearLearnedFees();
});

test('refresh rate is validated and can be reset', () => {
  assert.equal(updateSettings({ refreshSeconds: 2 }).refreshSeconds, 2);
  assert.throws(() => updateSettings({ refreshSeconds: 0 }));
  assert.throws(() => updateSettings({ refreshSeconds: 9999 }));
  updateSettings({ refreshSeconds: null });
  assert.ok(getSettings().refreshSeconds >= 1);
});

test('assets can be added and removed while running, and positions block removal', async (ctx) => {
  const t = new Trader();
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const before = t.assets.length;
  await t.addAsset('kraken:ADA/USD');
  assert.equal(t.assets.length, before + 1);
  await assert.rejects(() => t.addAsset('kraken:ADA/USD'), /already/);
  await assert.rejects(() => t.addAsset('nosuchexchange:BTC/USDT'), /Unknown exchange/);

  const id = 'kraken:ADA/USD';
  t.executor.open(id, 1, { qty: 10 });
  assert.throws(() => t.removeAsset(id), /Close the open position/);
  t.executor.close(id, 1);
  t.removeAsset(id);
  assert.equal(t.assets.length, before);
  assert.ok(!t.getStatus().symbols.some(s => s.symbol === id));
  t.stop();
});

test('a live tick can trigger the stop-loss before the candle closes', async (ctx) => {
  const t = new Trader();
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const id = t.assets[0].id;
  const entry = t.state[id].lastPrice;
  t.executor.open(id, entry, { qty: 1, stopLossPct: 0.02 });
  t.handleTick(id, entry * 0.97);
  assert.equal(t.executor.getPosition(id), null);
  assert.equal(t.executor.trades.at(-1).reason, 'stop-loss');
  t.stop();
});

test('launcher prints help without starting anything', () => {
  const r = spawnSync(process.execPath, ['scripts/run.js', '--help'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /--demo/);
});

test.after(() => { try { fs.unlinkSync(process.env.ASSET_STORE); } catch { /* none */ } });
