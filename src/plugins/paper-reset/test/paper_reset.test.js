import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-paper-reset-${process.pid}.json`);

const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');
const { handleCommand } = await import('../../notify-telegram/telegramCommands.js'); // test only: how the Telegram plugin runs these commands
const { traderHandle } = await import('../../../core/traderHandle.js');
const { startPlugins } = await import('../../../core/plugins/boot.js');
const { registry: plugins } = await startPlugins();

const BTC = 'binance:BTC/USDT';
const route = (p) => plugins.routes.find(r => r.path === p);
const call = async (p) => { let out; let code = 200; await route(p).handler({}, { json: (v) => { out = v; }, status: (c) => { code = c; return { json: (v) => { out = v; } }; } }); return { code, out }; };

function traderWithTrades(opts = {}) {
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins, ...opts });
  const ex = t.executor;
  ex.open(BTC, 100, { qty: 10 });
  ex.close(BTC, 110, 'signal');
  ex.open(BTC, 100, { qty: 5 });
  return t;
}

test('reset statistics: counts start again, cash, positions and the trades list stay', async () => {
  const t = traderWithTrades();
  const cash = t.executor.cash;
  assert.equal(t.executor.getStats().totalTrades, 3);
  const { code, out } = await call('/paper/reset-stats');
  assert.equal(code, 200);
  assert.equal(out.stats.totalTrades, 0);
  assert.equal(out.stats.realizedPnl, 0);
  assert.equal(out.stats.feesPaid, 0);
  assert.equal(t.executor.cash, cash);
  assert.equal(t.executor.openCount(), 1);
  assert.equal(t.executor.trades.length, 3);
  assert.ok(t.getStatus().paperReset.statsSince > 0);
  t.executor.close(BTC, 120, 'signal'); // a later trade counts again
  assert.equal(t.executor.getStats().closedTrades, 1);
});

test('reset statistics is saved: a restart keeps counting from the reset', () => {
  const stateFile = path.join(os.tmpdir(), `state-paper-reset-${process.pid}.json`);
  const a = traderWithTrades({ persist: true, stateFile });
  a.resetPaperStats();
  const b = new Trader({ assets: parseAssets([BTC]), demo: true, persist: true, stateFile, plugins });
  assert.equal(b.executor.getStats().totalTrades, 0);
  assert.equal(b.executor.trades.length, 3);
  for (const f of fs.readdirSync(os.tmpdir()).filter(f => f.startsWith(`state-paper-reset-${process.pid}`))) fs.rmSync(path.join(os.tmpdir(), f), { force: true });
});

test('fresh paper account: starting cash, no positions or trades, backed up, halt kept, real money untouched', async () => {
  const stateFile = path.join(os.tmpdir(), `state-paper-fresh-${process.pid}.json`);
  const t = traderWithTrades({ persist: true, stateFile });
  t.risk.halt('manual', 'test');
  const live = JSON.stringify(t.live.snapshot());
  const { out } = await call('/paper/fresh-account');
  assert.deepEqual(out, { success: true, closed: 1, backedUp: true });
  assert.equal(t.executor.cash, t.executor.startingEquity);
  assert.equal(t.executor.openCount(), 0);
  assert.equal(t.executor.trades.length, 0);
  assert.equal(t.risk.peakEquity, t.executor.startingEquity);
  assert.equal(t.risk.halted, true, 'a halt stays until Resume');
  assert.equal(JSON.stringify(t.live.snapshot()), live);
  const backups = fs.readdirSync(os.tmpdir()).filter(f => f.startsWith(`state-paper-fresh-${process.pid}-`));
  assert.ok(backups.length >= 1, 'the old state is backed up');
  for (const f of fs.readdirSync(os.tmpdir()).filter(f => f.startsWith(`state-paper-fresh-${process.pid}`))) fs.rmSync(path.join(os.tmpdir(), f), { force: true });
});

test('Telegram: /reset_stats and /fresh_account ask for /confirm first, other commands cancel', async () => {
  const t = traderWithTrades();
  const ctx = { pending: null, extra: plugins.chatCommands, handle: traderHandle(t) };
  assert.match(await handleCommand('/help', traderHandle(t), ctx), /\/reset_stats - Reset the paper statistics \(asks for \/confirm\)/);
  assert.match(await handleCommand('/reset_stats', traderHandle(t), ctx), /Send \/confirm/);
  assert.equal(t.executor.getStats().totalTrades, 3, 'nothing happens before /confirm');
  assert.match(await handleCommand('/confirm', traderHandle(t), ctx), /Paper statistics reset/);
  assert.equal(t.executor.getStats().totalTrades, 0);

  assert.match(await handleCommand('/fresh_account', traderHandle(t), ctx), /the 1 open paper position is closed/);
  await handleCommand('/list', traderHandle(t), ctx); // cancels
  assert.match(await handleCommand('/confirm', traderHandle(t), ctx), /Nothing to confirm/);
  assert.equal(t.executor.openCount(), 1);
  await handleCommand('/fresh_account', traderHandle(t), ctx);
  assert.match(await handleCommand('/confirm', traderHandle(t), ctx), /Fresh paper account started \(1 paper position closed\)/);
  assert.equal(t.executor.openCount(), 0);
});
