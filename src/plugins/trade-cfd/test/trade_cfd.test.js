// trade-cfd plugin: its settings, the direction it gives each asset, and the trader opening and covering a
// paper short through it. Real money always stays long.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-trade-cfd-${process.pid}.json`);

const { defaultsFromEnv, validate, directionOf } = await import('../settings.js');
const { default: register } = await import('../index.js');
const { directionFor } = await import('../../../strategy/direction.js');
const { PluginRegistry } = await import('../../../core/plugins/registry.js');
const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');
const { updateSettings, setStrategyOverride } = await import('../../../settings.js');

const BTC = 'binance:BTC/USDT';

test('settings: long by default, CFD_DIRECTION, per-asset choices merge and null removes one', () => {
  assert.deepEqual(defaultsFromEnv({}), { direction: 'long', assets: {} });
  assert.deepEqual(defaultsFromEnv({ CFD_DIRECTION: 'Both' }), { direction: 'both', assets: {} });
  assert.deepEqual(defaultsFromEnv({ CFD_DIRECTION: 'sideways' }), { direction: 'long', assets: {} });
  let s = validate({ assets: { [BTC]: 'short' } }, defaultsFromEnv({}));
  s = validate({ assets: { 'alpaca:AAPL': 'both' } }, s);
  assert.deepEqual(s.assets, { [BTC]: 'short', 'alpaca:AAPL': 'both' });
  s = validate({ assets: { [BTC]: null } }, s);
  assert.deepEqual(s.assets, { 'alpaca:AAPL': 'both' });
  assert.throws(() => validate({ direction: 'up' }, s), /cfd.direction must be one of long, short, both/);
  assert.throws(() => validate({ assets: { [BTC]: 'up' } }, s), /must be one of/);
  assert.throws(() => validate({ assets: { nocolon: 'short' } }, s), /not an asset id/);
  assert.throws(() => validate({ assets: [] }, s), /must be an object/);
  assert.equal(directionOf(s, { id: 'alpaca:AAPL' }), 'both');
  assert.equal(directionOf(s, { id: BTC }), 'long', 'no own choice = the default');
});

test('register adds a direction hook that reads the current settings', () => {
  let s = { direction: 'long', assets: {} };
  const hooks = [];
  register({ setting: () => () => s, direction: (fn) => hooks.push({ plugin: 'trade-cfd', fn }) });
  assert.equal(hooks.length, 1);
  assert.equal(directionFor(hooks, { id: BTC }), 'long');
  s = { direction: 'short', assets: {} };
  assert.equal(directionFor(hooks, { id: BTC }), 'short');
  assert.equal(directionFor(hooks, { id: BTC }, { live: true }), 'long', 'real money stays long');
  assert.equal(directionFor([{ plugin: 'x', fn: () => { throw new Error('boom'); } }], { id: BTC }), 'long', 'a failing hook = long');
  assert.equal(directionFor([], { id: BTC }), 'long', 'no plugin = long');
});

test('trader: with direction short, a breakdown opens a paper short and a breakout covers it', () => {
  const plugins = new PluginRegistry();
  plugins.directions.push({ plugin: 'trade-cfd', fn: () => 'short' });
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins });
  setStrategyOverride(BTC, 'breakout'); // buy above the 20-candle high, sell below the 10-candle low
  const ts0 = Date.now() - 200 * 300_000;
  let k = 0;
  const candle = (close) => ({ timestamp: ts0 + (k++) * 300_000, open: close, high: close, low: close, close });
  try {
    assert.equal(t.directionOf(BTC), 'short');
    for (let i = 0; i < 30; i++) t.handleCandle(BTC, candle(100), { quiet: true });
    updateSettings({ behavior: 'auto' });
    t.handleCandle(BTC, candle(99)); // below the low: a long would sell, so a short opens
    const pos = t.executor.getPosition(BTC);
    assert.ok(pos?.short, 'opened a short');
    assert.ok(pos.stop > pos.entry, 'its stop is above the entry');
    assert.equal(t.state[BTC].lastSignal, 'short');
    t.handleCandle(BTC, candle(95));
    assert.ok(t.executor.getPosition(BTC)?.short, 'still short while it falls');
    t.handleCandle(BTC, candle(100.5)); // above the 20-candle high (100), below its stop: covers on the signal
    assert.equal(t.executor.getPosition(BTC), null);
    assert.equal(t.state[BTC].lastSignal, 'cover');
    const [open, close] = t.executor.trades.slice(-2);
    assert.equal(open.side, 'buy');
    assert.equal(open.short, true);
    assert.equal(close.side, 'sell');
    assert.equal(close.short, true);
    assert.equal(close.reason, 'signal');
    assert.ok(close.pnl < 0, 'bought back higher than it sold: a loss');
  } finally {
    updateSettings({ behavior: 'approve' });
    setStrategyOverride(BTC, null);
  }
});

test('trader: without a direction plugin nothing changes (no shorts)', () => {
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins: new PluginRegistry() });
  assert.equal(t.directionOf(BTC), 'long');
  setStrategyOverride(BTC, 'breakout');
  const ts0 = Date.now() - 200 * 300_000;
  let k = 0;
  const candle = (close) => ({ timestamp: ts0 + (k++) * 300_000, open: close, high: close, low: close, close });
  try {
    for (let i = 0; i < 30; i++) t.handleCandle(BTC, candle(100), { quiet: true });
    updateSettings({ behavior: 'auto' });
    t.handleCandle(BTC, candle(99));
    assert.equal(t.executor.getPosition(BTC), null);
    assert.equal(t.state[BTC].lastSignal, 'hold', 'the strategy answer as before: nothing to sell');
  } finally {
    updateSettings({ behavior: 'approve' });
    setStrategyOverride(BTC, null);
  }
});
