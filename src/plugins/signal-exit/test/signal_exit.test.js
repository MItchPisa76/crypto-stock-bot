// signal-exit plugin: its settings, the decision for each choice (long and short), what it registers, and the
// trader keeping a paper position on a sell signal through it. Without the plugin the signal sells, as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-signal-exit-${process.pid}.json`);

const { CHOICES, DEFAULTS, validate, choiceOf, decide } = await import('../settings.js');
const { default: register } = await import('../index.js');
const { PluginRegistry } = await import('../../../core/plugins/registry.js');
const { makePluginApi } = await import('../../../core/pluginApi.js');
const { default: Trader } = await import('../../../trader.js');
const { parseAssets } = await import('../../../assets.js');
const { updateSettings, setStrategyOverride } = await import('../../../settings.js');

const BTC = 'binance:BTC/USDT';
const long = (over = {}) => ({ price: 100, short: false, entry: 99, breakEven: 99.5, choice: null, ...over });
const s = (over = {}) => ({ ...DEFAULTS, ...over });

test('settings: defaults keep the old behaviour; bad values are refused with a readable error', () => {
  assert.deepEqual(DEFAULTS, { mode: 'sell', tightenPct: 0.01 });
  assert.deepEqual(CHOICES.map((c) => c.id), ['sell', 'fees', 'tighten', 'ignore']);
  assert.deepEqual(validate({ mode: 'fees' }, DEFAULTS), { mode: 'fees', tightenPct: 0.01 });
  assert.deepEqual(validate({ tightenPct: 0.02 }, DEFAULTS), { mode: 'sell', tightenPct: 0.02 });
  assert.throws(() => validate({ mode: 'later' }, DEFAULTS), /must be one of sell, fees, tighten, ignore/);
  assert.throws(() => validate({ tightenPct: 0 }, DEFAULTS), /above 0/);
  assert.throws(() => validate({ tightenPct: 0.5 }, DEFAULTS), /at most 20%/);
  assert.throws(() => validate({ tightenPct: 'x' }, DEFAULTS), /tightenPct/);
});

test('choiceOf: the position\'s own choice wins, an unknown one falls back to the setting', () => {
  assert.equal(choiceOf({ choice: 'ignore' }, s({ mode: 'fees' })), 'ignore');
  assert.equal(choiceOf({ choice: null }, s({ mode: 'fees' })), 'fees');
  assert.equal(choiceOf({ choice: 'nonsense' }, s({ mode: 'tighten' })), 'tighten');
});

test('decide: sell, ignore and tighten (long and short)', () => {
  assert.equal(decide(long(), s()), undefined, 'sell = no answer');
  assert.equal(decide(long({ choice: 'ignore' }), s()).hold, true);
  assert.equal(decide(long({ choice: 'tighten' }), s()).stop, 99);
  assert.equal(decide(long({ choice: 'tighten' }), s({ tightenPct: 0.02 })).stop, 98);
  assert.equal(decide(long({ choice: 'tighten', short: true }), s()).stop, 101, 'a short tightens down to above the price');
});

test('decide: fees = sell once the gain covers the fees, keep below; a short mirrored; no break-even = sell', () => {
  assert.equal(decide(long({ choice: 'fees', price: 99.4 }), s()).hold, true, 'below break-even: keep');
  assert.match(decide(long({ choice: 'fees', price: 99.4 }), s()).reason, /fees not covered/);
  assert.equal(decide(long({ choice: 'fees', price: 99.5 }), s()), undefined, 'at break-even: sell');
  assert.equal(decide(long({ choice: 'fees', price: 101 }), s()), undefined);
  const short = { choice: 'fees', short: true, entry: 100, breakEven: 99.6 };
  assert.equal(decide(long({ ...short, price: 99.8 }), s()).hold, true, 'a short above its break-even: keep');
  assert.equal(decide(long({ ...short, price: 99.5 }), s()), undefined, 'below it: cover');
  assert.equal(decide(long({ choice: 'fees', breakEven: null }), s()), undefined);
});

test('register: a settings section, the exit-signal hook and the form field', () => {
  const registry = new PluginRegistry();
  registry.plugins.push({ name: 'signal-exit', adds: [] });
  const api = makePluginApi({ plugin: { name: 'signal-exit' }, registry, bus: { on() {}, emit() {} }, logger: console, config: {}, registerVenue() {}, addStrategy() {} });
  register(api);
  assert.equal(registry.settings[0].section, 'signalExit');
  assert.equal(registry.exitSignals.length, 1);
  assert.equal(registry.exitSignals[0].fn(long()), undefined, 'default setting = sell');
  assert.equal(registry.exitSignals[0].fn(long({ choice: 'ignore' })).hold, true);
  assert.ok(registry.tabs.some((t) => t.kind === 'panel' && t.id === 'open-position-fields'));
});

test('trader: a position opened with "ignore" stays open on the sell signal; real stops still apply', () => {
  const plugins = new PluginRegistry();
  plugins.exitSignals.push({ plugin: 'signal-exit', fn: (ctx) => decide(ctx, s()) });
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins });
  setStrategyOverride(BTC, 'breakout'); // sells below the 10-candle low
  const ts0 = Date.now() - 200 * 300_000;
  let k = 0;
  const candle = (close) => ({ timestamp: ts0 + (k++) * 300_000, open: close, high: close, low: close, close });
  try {
    for (let i = 0; i < 30; i++) t.handleCandle(BTC, candle(100), { quiet: true });
    t.openPosition(BTC, { value: 500, stopLossPct: 0.05, signalExit: 'ignore' });
    updateSettings({ behavior: 'auto' });
    t.handleCandle(BTC, candle(99)); // a sell signal (below the low), above the 5% stop
    assert.ok(t.executor.getPosition(BTC), 'kept on the signal');
    t.handleCandle(BTC, candle(90)); // through the stop
    assert.equal(t.executor.getPosition(BTC), null);
    assert.equal(t.executor.trades.at(-1).reason, 'stop-loss', 'the stop still closes it');
  } finally {
    updateSettings({ behavior: 'approve' });
    setStrategyOverride(BTC, null);
  }
});
