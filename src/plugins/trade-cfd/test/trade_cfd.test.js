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
  const lev = [];
  register({ setting: () => () => s, direction: (fn) => hooks.push({ plugin: 'trade-cfd', fn }), leverage: (fn) => lev.push(fn) });
  assert.equal(hooks.length, 1);
  assert.equal(lev.length, 1);
  assert.equal(lev[0]({ id: 'alpaca:AAPL', type: 'stock' }), true, 'stocks may use leverage, like a CFD');
  assert.equal(directionFor(hooks, { id: BTC }), 'long');
  s = { direction: 'short', assets: {} };
  assert.equal(directionFor(hooks, { id: BTC }), 'short');
  assert.equal(directionFor(hooks, { id: BTC }, { live: true }), 'long', 'real money stays long');
  assert.equal(directionFor(hooks, { id: BTC }, { live: true, liveShorts: true }), 'short', 'real money follows the plugin only with every CFD lock open');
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

test('Open position form: stocks get leverage only with the plugin, paper only, up to the same ceiling', () => {
  const AAPL = 'alpaca:AAPL';
  const plain = new Trader({ assets: parseAssets([AAPL]), demo: true, plugins: new PluginRegistry() });
  plain.state[AAPL].lastPrice = 200;
  assert.equal(plain.manualPreview(AAPL, { leverage: 2 }).canLeverage, false);
  assert.throws(() => plain.openPosition(AAPL, { value: 400, leverage: 2 }), /Stocks trade without leverage/);

  const plugins = new PluginRegistry();
  plugins.leverage.push({ plugin: 'trade-cfd', fn: () => true });
  const t = new Trader({ assets: parseAssets([AAPL]), demo: true, plugins });
  t.state[AAPL].lastPrice = 200;
  const p = t.manualPreview(AAPL, { leverage: 2 });
  assert.equal(p.canLeverage, true);
  assert.equal(p.leverage, 2);
  assert.ok(p.liquidationPrice > 0 && p.liquidationPrice < 200);
  const ceiling = p.leverageCeiling;
  assert.throws(() => t.manualPreview(AAPL, { leverage: ceiling + 1 }), /Leverage must be between 1x and/);
  const pos = t.openPosition(AAPL, { value: 2000, stopLossPct: 0.05, leverage: 2 });
  assert.equal(pos.leverage, 2);
  assert.ok(pos.liquidation > 0 && pos.liquidation < pos.entry);

  const bad = new PluginRegistry();
  bad.leverage.push({ plugin: 'bad', fn: () => { throw new Error('boom'); } });
  const u = new Trader({ assets: parseAssets([AAPL]), demo: true, plugins: bad });
  u.state[AAPL].lastPrice = 200;
  assert.equal(u.manualPreview(AAPL).canLeverage, false, 'a failing hook allows nothing');
});

test('Open position form: a short by hand with the plugin (liquidation above, stop above), refused without it', () => {
  const plain = new Trader({ assets: parseAssets([BTC]), demo: true, plugins: new PluginRegistry() });
  plain.state[BTC].lastPrice = 100;
  const p0 = plain.manualPreview(BTC, { short: true });
  assert.equal(p0.canShort, false);
  assert.equal(p0.short, false, 'no plugin: the preview stays long');
  assert.throws(() => plain.openPosition(BTC, { value: 1000, short: true }), /need the trade-cfd plugin/);

  const plugins = new PluginRegistry();
  plugins.directions.push({ plugin: 'trade-cfd', fn: () => 'short' });
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins });
  t.state[BTC].lastPrice = 100;
  const p = t.manualPreview(BTC, { short: true, leverage: 2 });
  assert.equal(p.canShort, true);
  assert.equal(p.direction, 'short', 'the form starts on short for this asset');
  assert.equal(p.short, true);
  assert.ok(p.liquidationPrice > 100, 'a short is liquidated when the price rises');
  assert.ok(t.manualPreview(BTC, { short: true }).liquidationPrice > 100, 'even at 1x');
  assert.equal(t.manualPreview(BTC).liquidationPrice, null, 'a long at 1x has none');
  assert.throws(() => t.openPosition(BTC, { value: 1000, stopLossPct: 0.05, takeProfitPct: 1, short: true }), /cannot gain more than 100%/);

  const pos = t.openPosition(BTC, { value: 1000, stopLossPct: 0.05, takeProfitPct: 0.1, leverage: 2, short: true });
  assert.equal(pos.short, true);
  assert.equal(pos.manual, true);
  assert.equal(pos.leverage, 2);
  assert.ok(Math.abs(pos.qty * pos.entry - 1000) < 0.01, 'the amount is the position value');
  assert.ok(pos.stop > pos.entry && pos.takeProfit < pos.entry && pos.liquidation > pos.stop);
  const trade = t.executor.trades.at(-1);
  assert.equal(trade.short, true);
  assert.equal(trade.manual, true);
});
