import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-restore-${process.pid}.json`);

const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');
const { updateSettings, getSettings } = await import('../src/settings.js');
const { default: PaperExecutor } = await import('../src/executor/paper.js');
const { RiskManager } = await import('../src/risk/riskManager.js');

const file = path.join(os.tmpdir(), `state-${process.pid}.json`);
const make = (specs = ['binance:BTC/USDT']) => new Trader({
  assets: parseAssets(specs), demo: true, persist: true, stateFile: file,
  executor: new PaperExecutor(10_000, { feePct: 0.001, slippagePct: 0 }), risk: new RiskManager({ startingEquity: 10_000 }),
});

test.after(() => {
  for (const f of [file, process.env.ASSET_STORE]) { try { fs.unlinkSync(f); } catch { /* none */ } }
  updateSettings({ behavior: 'approve', leverage: 1, risk: { stopLossPct: null } });
});

test('a restart restores cash, positions, trades, risk state, settings and the running flag', async (ctx) => {
  const a = make();
  await a.start();
  ctx.after(() => a.stop()); // also when a check fails: a running feed would keep the file from ending
  const id = 'binance:BTC/USDT';
  const price = a.state[id].lastPrice;
  a.executor.open('kraken:SOL/USD', 100, { qty: 2, stopLossPct: 0.5 }); // asset not in the list
  a.executor.close('kraken:SOL/USD', 110);
  a.executor.open(id, price, { qty: 0.01, stopLossPct: 0.5 });
  updateSettings({ behavior: 'auto', leverage: 2, risk: { stopLossPct: 0.04 } });
  a.risk.halt('manual', 'test');
  a.shutdown();

  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.running, true);

  updateSettings({ behavior: 'approve', leverage: 1, risk: { stopLossPct: null } }); // as after a fresh process start
  const b = make();
  assert.ok(Math.abs(b.executor.cash - a.executor.cash) < 1e-9);
  assert.equal(b.executor.trades.length, 3);
  assert.equal(b.executor.getPosition(id).qty, 0.01);
  assert.equal(b.risk.halted, true);
  assert.equal(getSettings().behavior, 'auto');
  assert.equal(getSettings().leverage, 2);
  assert.equal(getSettings().riskOverrides.stopLossPct, 0.04);
  assert.equal(b.restored.wasRunning, true);
  assert.equal(b.restored.positions, 1);
  assert.equal(b.getStatus().restored.trades, 3);
});

test('an open position brings its asset back, and pressing stop is remembered', async () => {
  const a = make(['binance:BTC/USDT']);
  a.executor.positions = {};
  a.executor.open('kraken:SOL/USD', 100, { qty: 1, stopLossPct: 0.5 });
  a.save({ running: false });

  const b = make(['binance:BTC/USDT']);
  assert.ok(b.symbols.includes('kraken:SOL/USD'));
  assert.ok(b.state['kraken:SOL/USD']);
  assert.equal(b.restored.wasRunning, false);
});

test('a corrupt or missing state file starts a fresh account', () => {
  fs.writeFileSync(file, '{not json');
  const t = make();
  assert.equal(t.restored, null);
  assert.equal(t.executor.cash, 10_000);
  fs.unlinkSync(file);
  assert.equal(make().restored, null);
});

test('a stop hit while the bot was off closes the restored position on start', async (ctx) => {
  const a = make();
  a.executor.positions = {};
  const id = 'binance:BTC/USDT';
  a.executor.open(id, 1_000_000, { qty: 0.001, stopLossPct: 0.01 }); // far above the demo price
  a.save({ running: false });
  const s = JSON.parse(fs.readFileSync(file, 'utf8'));
  s.lastTs = { [id]: 1 };
  fs.writeFileSync(file, JSON.stringify(s));

  const b = make();
  await b.start();
  ctx.after(() => b.stop()); // also when a check fails: a running feed would keep the file from ending
  assert.equal(b.executor.getPosition(id), null);
  assert.equal(b.executor.trades.at(-1).reason, 'stop-loss');
  b.stop();
});

test('a new STARTING_EQUITY starts a fresh account, keeps settings and backs up the old one', () => {
  const a = make();
  a.executor.positions = {};
  a.executor.open('kraken:SOL/USD', 100, { qty: 5, stopLossPct: 0.5 });
  updateSettings({ behavior: 'auto' });
  a.save({ running: true });
  updateSettings({ behavior: 'approve' });

  const before = new Set(fs.readdirSync(os.tmpdir()));
  const b = new Trader({
    assets: parseAssets(['binance:BTC/USDT']), demo: true, persist: true, stateFile: file,
    executor: new PaperExecutor(1000, { feePct: 0.001, slippagePct: 0 }), risk: new RiskManager({ startingEquity: 1000 }),
  });
  assert.equal(b.executor.cash, 1000);
  assert.equal(b.executor.startingEquity, 1000);
  assert.equal(b.executor.openCount(), 0);
  assert.equal(b.risk.peakEquity, 1000);
  assert.deepEqual(b.restored.newAccount, { from: 10_000, to: 1000, backedUp: true });
  assert.equal(b.restored.wasRunning, true);
  assert.equal(getSettings().behavior, 'auto');

  const backups = fs.readdirSync(os.tmpdir()).filter(f => !before.has(f) && f.startsWith(`state-${process.pid}-`));
  assert.equal(backups.length, 1);
  const old = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), backups[0]), 'utf8'));
  assert.equal(old.executor.startingEquity, 10_000);
  fs.unlinkSync(path.join(os.tmpdir(), backups[0]));

  // the next restart with the same amount restores normally
  const c = new Trader({
    assets: parseAssets(['binance:BTC/USDT']), demo: true, persist: true, stateFile: file,
    executor: new PaperExecutor(1000, { feePct: 0.001, slippagePct: 0 }), risk: new RiskManager({ startingEquity: 1000 }),
  });
  assert.equal(c.restored.newAccount, undefined);
  assert.equal(c.executor.cash, 1000);
});
