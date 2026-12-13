// The core side of api.exitSignal: the runner that reads the plugins' answers, the executor's tightenStop,
// and the trader keeping (or not) a paper position on a sell signal. Without such a plugin nothing changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-exit-signal-${process.pid}.json`);

const { runExitSignal } = await import('../src/core/plugins/hooks.js');
const { default: PaperExecutor } = await import('../src/executor/paper.js');
const { PluginRegistry } = await import('../src/core/plugins/registry.js');
const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');
const { updateSettings, setStrategyOverride } = await import('../src/settings.js');

const BTC = 'binance:BTC/USDT';
const quiet = { info() {}, warn() {}, error() {}, debug() {} };

test('runExitSignal: no answer = sell; hold and stop pass through; a failing or odd answer = sell', () => {
  assert.equal(runExitSignal([], {}), null);
  assert.equal(runExitSignal([{ plugin: 'a', fn: () => undefined }], {}), null);
  assert.deepEqual(runExitSignal([{ plugin: 'a', fn: () => ({ hold: true, reason: 'why' }) }], {}), { hold: true, reason: 'why', plugin: 'a' });
  assert.deepEqual(runExitSignal([{ plugin: 'a', fn: () => ({ stop: 99 }) }], {}), { stop: 99, reason: '', plugin: 'a' });
  const errors = [];
  assert.equal(runExitSignal([{ plugin: 'a', fn: () => { throw new Error('boom'); } }, { plugin: 'b', fn: () => ({ hold: true }) }], {}, { onError: (p) => errors.push(p) }), null);
  assert.deepEqual(errors, ['a']);
  assert.equal(runExitSignal([{ plugin: 'a', fn: () => ({ stop: -1 }) }], {}), null, 'a bad stop = sell');
  assert.equal(runExitSignal([{ plugin: 'a', fn: () => ({ hold: 'yes' }) }], {}), null, 'hold must be true');
  // no opinion from the first: the next one decides
  assert.equal(runExitSignal([{ plugin: 'a', fn: () => null }, { plugin: 'b', fn: () => ({ hold: true }) }], {}).plugin, 'b');
});

test('tightenStop: only closer to the price, never past it; a short mirrored', () => {
  const ex = new PaperExecutor(10_000, { feePct: 0, slippagePct: 0, logger: quiet });
  ex.open('L', 100, { qty: 1, stopLossPct: 0.05 });
  ex.lastPrices.L = 110;
  assert.equal(ex.tightenStop('L', 94), false, 'lower than the stop: no');
  assert.equal(ex.tightenStop('L', 110), false, 'at the price: no');
  assert.equal(ex.tightenStop('L', 108), true);
  assert.equal(ex.getPosition('L').stop, 108);
  assert.equal(ex.tightenStop('L', 107), false, 'never back down');
  ex.open('S', 100, { qty: 1, stopLossPct: 0.05, short: true });
  ex.lastPrices.S = 90;
  assert.equal(ex.tightenStop('S', 106), false, 'above a short stop: no');
  assert.equal(ex.tightenStop('S', 89), false, 'past the price: no');
  assert.equal(ex.tightenStop('S', 92), true);
  assert.equal(ex.getPosition('S').stop, 92);
  assert.equal(ex.tightenStop('X', 1), false, 'no position');
});

// breakout: buys above the 20-candle high, sells below the 10-candle low
function run(plugins, after) {
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins });
  setStrategyOverride(BTC, 'breakout');
  const ts0 = Date.now() - 200 * 300_000;
  let k = 0;
  const candle = (close) => ({ timestamp: ts0 + (k++) * 300_000, open: close, high: close, low: close, close });
  try {
    for (let i = 0; i < 30; i++) t.handleCandle(BTC, candle(100), { quiet: true });
    updateSettings({ behavior: 'auto' });
    t.handleCandle(BTC, candle(101)); // above the high: buys
    assert.ok(t.executor.getPosition(BTC), 'bought');
    t.handleCandle(BTC, candle(99.8)); // below the 10-candle low: a sell signal, above the stop
    after(t);
  } finally {
    updateSettings({ behavior: 'approve' });
    setStrategyOverride(BTC, null);
  }
}

test('trader: without an exitSignal plugin the sell signal sells, as before', () => {
  run(new PluginRegistry(), (t) => {
    assert.equal(t.executor.getPosition(BTC), null);
    assert.equal(t.executor.trades.at(-1).reason, 'signal');
  });
});

test('trader: a plugin answering hold keeps the position and sees the context', () => {
  const plugins = new PluginRegistry();
  const seen = [];
  plugins.exitSignals.push({ plugin: 'x', fn: (ctx) => { seen.push(ctx); return { hold: true, reason: 'fees not covered' }; } });
  run(plugins, (t) => {
    assert.ok(t.executor.getPosition(BTC), 'still open');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].id, BTC);
    assert.equal(seen[0].price, 99.8);
    assert.equal(seen[0].choice, null, 'no choice saved on a bot position');
    assert.equal(seen[0].manual, false);
    assert.ok(seen[0].breakEven > seen[0].entry, 'break-even above the entry');
  });
});

test('trader: a plugin answering a stop tightens it and keeps the position', () => {
  const plugins = new PluginRegistry();
  plugins.exitSignals.push({ plugin: 'x', fn: (ctx) => ({ stop: ctx.price * 0.995 }) }); // above the 2-3% stop from 101
  run(plugins, (t) => {
    const pos = t.executor.getPosition(BTC);
    assert.ok(pos, 'still open');
    assert.ok(Math.abs(pos.stop - 99.8 * 0.995) < 1e-9, 'stop moved under the price');
  });
});

test('openPosition keeps the signalExit choice on the position and refuses an odd one', () => {
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins: new PluginRegistry() });
  const ts0 = Date.now() - 200 * 300_000;
  for (let i = 0; i < 30; i++) t.handleCandle(BTC, { timestamp: ts0 + i * 300_000, open: 100, high: 100, low: 100, close: 100 }, { quiet: true });
  assert.throws(() => t.openPosition(BTC, { value: 100, signalExit: 'DROP TABLE' }), /Unknown choice/);
  const pos = t.openPosition(BTC, { value: 100, signalExit: 'fees' });
  assert.equal(pos.signalExit, 'fees');
  assert.equal(t.getStatus().positions[0].signalExit, 'fees', 'in the status too');
});
