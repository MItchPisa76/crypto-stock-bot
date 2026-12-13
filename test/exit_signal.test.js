// What a sell signal does to an open position: the strategy option "On a sell signal" (signals plugin,
// src/strategy/signals.js), added to every strategy, the executor's tightenStop, the trader (paper) and the backtester using the same rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-exit-signal-${process.pid}.json`);

const { DEFAULTS: EXIT_DEFAULTS } = await import('../src/plugins/signals/options.js');
const { STRATEGIES, optionsOf, defaultsOf } = await import('../src/strategy/index.js');
const { setStrategyOptions, restoreStrategyOptions } = await import('../src/strategy/userOptions.js');
const { default: PaperExecutor } = await import('../src/executor/paper.js');
const { PluginRegistry } = await import('../src/core/plugins/registry.js');
const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');
const { updateSettings, setStrategyOverride } = await import('../src/settings.js');
const { runBacktest } = await import('../src/backtest/engine.js');

const BTC = 'binance:BTC/USDT';
const quiet = { info() {}, warn() {}, error() {}, debug() {} };

// the rules themselves (exitAction / exitChoiceOf before) are tested in src/plugins/signals/test/signals.test.js

test('every strategy has the two exit options, defaults sell / 1%', () => {
  assert.ok(Object.keys(STRATEGIES).length > 0);
  for (const [id, def] of Object.entries(STRATEGIES)) {
    const keys = optionsOf(def).map((o) => o.key);
    assert.ok(keys.includes('signalExit') && keys.includes('tightenPct'), id);
    assert.equal(defaultsOf(def).signalExit, EXIT_DEFAULTS.signalExit, id);
    assert.equal(defaultsOf(def).tightenPct, EXIT_DEFAULTS.tightenPct, id);
  }
  assert.throws(() => setStrategyOptions({ strategy: 'breakout', values: { signalExit: 'later' } }), /must be one of/);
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
function run(choice, after) {
  restoreStrategyOptions(choice ? { assets: { [BTC]: { breakout: { signalExit: choice, tightenPct: 0.5 } } } } : {});
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins: new PluginRegistry() });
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
    restoreStrategyOptions({});
  }
}

test('trader: the default (sell) sells on the signal, as before', () => {
  run(null, (t) => {
    assert.equal(t.executor.getPosition(BTC), null);
    assert.equal(t.executor.trades.at(-1).reason, 'signal');
  });
});

test('trader: "ignore" and "fees" keep the position on the signal', () => {
  run('ignore', (t) => assert.ok(t.executor.getPosition(BTC)));
  run('fees', (t) => assert.ok(t.executor.getPosition(BTC), 'below the fees-covered price'));
});

test('trader: "tighten" keeps it and moves the stop to 0.5% under the price', () => {
  run('tighten', (t) => {
    const pos = t.executor.getPosition(BTC);
    assert.ok(pos, 'still open');
    assert.ok(Math.abs(pos.stop - 99.8 * 0.995) < 1e-9, `stop ${pos.stop}`);
  });
});

test('openPosition keeps its own choice, refuses an unknown one; the preview gives the strategy\'s', () => {
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins: new PluginRegistry() });
  const ts0 = Date.now() - 200 * 300_000;
  for (let i = 0; i < 30; i++) t.handleCandle(BTC, { timestamp: ts0 + i * 300_000, open: 100, high: 100, low: 100, close: 100 }, { quiet: true });
  assert.equal(t.manualPreview(BTC).signalExit, 'sell');
  assert.throws(() => t.openPosition(BTC, { value: 100, signalExit: 'later' }), /Unknown choice/);
  const pos = t.openPosition(BTC, { value: 100, signalExit: 'fees' });
  assert.equal(pos.signalExit, 'fees');
  assert.equal(t.getStatus().positions[0].signalExit, 'fees', 'in the status too');
});

test('backtest: the option changes the result the same way (ignore keeps until the stop)', () => {
  // up to a breakout, a dip that gives a sell signal, then a rally: "ignore" rides it, "sell" is out
  const closes = [...Array(30).fill(100), 101, 99.8, 99.9, 100.5, 102, 104, 106, 108, 110, 112];
  const candles = closes.map((c, i) => ({ timestamp: 1_700_000_000_000 + i * 3_600_000, open: c, high: c, low: c, close: c, volume: 1 }));
  const risk = { feePct: 0, slippagePct: 0, takeProfitPct: 0, stopLossPct: 0.05, trailingStopPct: 0, maxDailyLossPct: 0, maxDrawdownPct: 0, maxPositionPct: 1, riskPerTradePct: 0.05 };
  const base = { name: 'breakout', breakoutEntry: 20, breakoutExit: 10, breakoutTrend: 0, cooldownCandles: 0 };
  const sell = runBacktest(candles, { strategy: base, risk });
  const ignore = runBacktest(candles, { strategy: { ...base, signalExit: 'ignore' }, risk });
  assert.ok(sell.trades.some((x) => x.reason === 'signal'), 'sold on the signal');
  assert.ok(!ignore.trades.some((x) => x.reason === 'signal'), 'never sold on the signal');
  assert.ok(ignore.metrics.totalReturnPct > sell.metrics.totalReturnPct, 'rode the rally');
});
