import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-paper-reset-${process.pid}.json`);

const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');
const { default: PaperExecutor } = await import('../../../executor/paper.js');
const { handleCommand } = await import('../../notify-telegram/telegramCommands.js'); // test only: how the Telegram plugin runs these commands
const { traderHandle } = await import('../../../core/traderHandle.js');
const { startPlugins } = await import('../../../core/plugins/boot.js');
const { registry: plugins } = await startPlugins();

const BTC = 'binance:BTC/USDT';
const route = (p) => plugins.routes.find(r => r.path === p);
const call = async (p, body) => { let out; let code = 200; await route(p).handler(body === undefined ? {} : { body }, { json: (v) => { out = v; }, status: (c) => { code = c; return { json: (v) => { out = v; } }; } }); return { code, out }; };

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

// owed from PR 152: the chosen starting amount
test('startFresh(amount): the new starting cash, remembered against the configured one; back to it = nothing kept', () => {
  const ex = new PaperExecutor(10000);
  ex.open(BTC, 100, { qty: 10 });
  ex.startFresh(5000);
  assert.equal(ex.startingEquity, 5000);
  assert.equal(ex.cash, 5000);
  assert.equal(ex.openCount(), 0);
  assert.equal(ex.trades.length, 0);
  assert.equal(ex.configuredStart, 10000, 'the STARTING_EQUITY it replaced');
  ex.startFresh(2000);
  assert.equal(ex.configuredStart, 10000, 'still compared with the configured amount');
  ex.startFresh(10000);
  assert.equal(ex.startingEquity, 10000);
  assert.equal(ex.configuredStart, null, 'back to the configured amount');
  ex.startFresh();
  assert.equal(ex.cash, 10000, 'no amount = the same starting cash');
  ex.startFresh(-5);
  assert.equal(ex.startingEquity, 10000, 'a bad amount changes nothing');
});

test('a chosen amount survives a restart; only a new STARTING_EQUITY starts a new account', () => {
  const stateFile = path.join(os.tmpdir(), `state-paper-amount-${process.pid}.json`);
  const make = (start) => new Trader({ assets: parseAssets([BTC]), demo: true, persist: true, stateFile, plugins, executor: new PaperExecutor(start) });
  const a = make(10000);
  a.freshPaperAccount({ amount: 5000 });
  const b = make(10000);
  assert.equal(b.executor.startingEquity, 5000, 'the restart keeps the chosen amount');
  assert.equal(b.executor.cash, 5000);
  assert.equal(b.restored?.newAccount, undefined, 'not taken as a new account');
  const c = make(20000);
  assert.equal(c.executor.startingEquity, 20000, 'a new STARTING_EQUITY starts afresh');
  assert.deepEqual(c.restored.newAccount && { from: c.restored.newAccount.from, to: c.restored.newAccount.to }, { from: 10000, to: 20000 });
  for (const f of fs.readdirSync(os.tmpdir()).filter(f => f.startsWith(`state-paper-amount-${process.pid}`))) fs.rmSync(path.join(os.tmpdir(), f), { force: true });
});

test('POST /api/paper/fresh-account: an amount is used, a bad one is refused with 400 and nothing changes', async () => {
  const t = traderWithTrades();
  const ok = await call('/paper/fresh-account', { amount: '7500' });
  assert.equal(ok.code, 200);
  assert.equal(t.executor.startingEquity, 7500);
  assert.equal(t.executor.cash, 7500);
  t.executor.open(BTC, 100, { qty: 1 });
  for (const amount of [0, -1, 'abc', 2_000_000_000]) {
    const bad = await call('/paper/fresh-account', { amount });
    assert.equal(bad.code, 400, String(amount));
    assert.equal(bad.out.success, false);
    assert.match(bad.out.message, /from 1 to 1,000,000,000/);
  }
  assert.equal(t.executor.openCount(), 1, 'a refused amount closes nothing');
  assert.equal(t.executor.startingEquity, 7500);
});

test('POST /api/paper/fresh-account with amounts: the paper money of one currency, or 400', async () => {
  const t = traderWithTrades();
  assert.equal((await call('/paper/fresh-account', { amounts: { EUR: 1000 } })).code, 200, 'one cash: the euro one is opened');
  assert.equal(t.executor.wallet.rate, 1 / 0.92, 'at the made-up demo rate');
  const { out } = await call('/paper/fresh-account', { amounts: { EUR: 500 } });
  assert.deepEqual(out, { success: true, closed: 0, backedUp: false });
  assert.equal(t.executor.wallet.cash, 500);
  assert.equal(t.executor.openCount(), 1, 'the dollar position stays');
  assert.equal((await call('/paper/fresh-account', { amounts: { GBP: 500 } })).code, 400);
});
