// A position's own reactions to signals (signals plugin): set when opened and changed later
// (trader setPositionSignals, POST /api/positions/signals), the form's choices from the preview, a watch selling
// at a candle close in the bot, and the watches and the buy-while-holding signal in backtests.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-position-signals-${process.pid}.json`);

await import('../src/strategy/index.js'); // loads the strategy plugins and the signals plugin
const { PluginRegistry } = await import('../src/core/plugins/registry.js');
const { default: Trader } = await import('../src/trader.js');
const { parseAssets } = await import('../src/assets.js');
const { updateSettings, setStrategyOverride } = await import('../src/settings.js');
const { runBacktest } = await import('../src/backtest/engine.js');

const BTC = 'binance:BTC/USDT';
const STEP = 300_000; // 5m candles

function traderAt100() {
  const t = new Trader({ assets: parseAssets([BTC]), demo: true, plugins: new PluginRegistry() });
  setStrategyOverride(BTC, 'breakout');
  const ts0 = Date.now() - 200 * STEP;
  let k = 0;
  const feed = (close, opts) => t.handleCandle(BTC, { timestamp: ts0 + (k++) * STEP, open: close, high: close, low: close, close }, opts);
  for (let i = 0; i < 30; i++) feed(100, { quiet: true });
  return { t, feed };
}

test('preview: the strategy\'s reactions as the form\'s defaults, and the choices a position may set', () => {
  const { t } = traderAt100();
  try {
    const p = t.manualPreview(BTC);
    assert.equal(p.signals.signalExit, 'sell');
    assert.equal(p.signals.sharpDrop, 'off');
    const keys = p.signalChoices.map((c) => c.key);
    assert.deepEqual(keys.sort(), ['buyAgain', 'feesTrail', 'noProgress', 'overbought', 'sharpDrop', 'signalExit', 'trendDown']);
    assert.ok(p.signalChoices.every((c) => c.label && c.choices.length >= 2));
  } finally { setStrategyOverride(BTC, null); }
});

test('openPosition keeps its own reactions, refuses a bad one; setPositionSignals changes and clears them', () => {
  const { t } = traderAt100();
  try {
    assert.throws(() => t.openPosition(BTC, { value: 100, signals: { sharpDrop: 'maybe' } }), /must be one of/);
    assert.throws(() => t.openPosition(BTC, { value: 100, signals: { dropPct: 2 } }), /not a reaction/);
    const pos = t.openPosition(BTC, { value: 100, signalExit: 'fees', signals: { sharpDrop: 'tighten' } });
    assert.deepEqual(pos.signals, { sharpDrop: 'tighten' });
    assert.equal(pos.signalExit, 'fees', 'the older field still works');
    assert.deepEqual(t.setPositionSignals(BTC, { signalExit: 'ignore', trendDown: 'sell' }), { signalExit: 'ignore', trendDown: 'sell' });
    const now = t.executor.getPosition(BTC);
    assert.equal(now.signalExit, undefined, 'the older field moves into signals');
    assert.deepEqual(t.getStatus().positions[0].signals, { signalExit: 'ignore', trendDown: 'sell' });
    assert.throws(() => t.setPositionSignals(BTC, { overbought: 'sell' }), /must be one of/);
    assert.deepEqual(t.setPositionSignals(BTC, {}), {}, 'empty = follow the strategy');
    assert.equal(t.executor.getPosition(BTC).signals, undefined);
    assert.throws(() => t.setPositionSignals('binance:ETH/USDT', {}), /No open position/);
  } finally { setStrategyOverride(BTC, null); }
});

test('trader: a position\'s own sharp-drop "sell" closes it at the candle close; without it the position stays', () => {
  for (const own of [{ signalExit: 'ignore', sharpDrop: 'sell' }, { signalExit: 'ignore' }]) {
    const { t, feed } = traderAt100();
    try {
      updateSettings({ behavior: 'auto' });
      t.openPosition(BTC, { value: 100, stopLossPct: 0.2, signals: own });
      feed(100); feed(100); feed(96); // -4% in 10 minutes, inside the 15-minute window
      const open = t.executor.getPosition(BTC);
      if (own.sharpDrop) assert.equal(open, null, 'sold on the sharp drop');
      else assert.ok(open, 'the sell signal is ignored and no watch is on');
    } finally {
      updateSettings({ behavior: 'approve' });
      setStrategyOverride(BTC, null);
    }
  }
});

test('trader: a buy signal while holding with "breakEven" moves the stop to where the fees are covered', () => {
  for (const buyAgain of ['breakEven', 'ignore']) {
    const { t, feed } = traderAt100();
    try {
      updateSettings({ behavior: 'auto' });
      t.openPosition(BTC, { value: 100, stopLossPct: 0.2, signals: { buyAgain } });
      const before = t.executor.getPosition(BTC).stop;
      const breakEven = t.executor.breakEven(BTC);
      feed(105); // a new 20-candle high: the strategy would buy now if it held nothing
      const pos = t.executor.getPosition(BTC);
      assert.ok(pos, 'never sold, never bought twice');
      assert.equal(t.executor.trades.filter((x) => x.side === 'buy').length, 1);
      if (buyAgain === 'breakEven') assert.ok(Math.abs(pos.stop - breakEven) < 1e-9, `stop ${pos.stop} vs ${breakEven}`);
      else assert.equal(pos.stop, before);
    } finally {
      updateSettings({ behavior: 'approve' });
      setStrategyOverride(BTC, null);
    }
  }
});

// backtests: the same rules, decided at each close
const RISK = { feePct: 0, slippagePct: 0, takeProfitPct: 0, stopLossPct: 0.2, trailingStopPct: 0, maxDailyLossPct: 0, maxDrawdownPct: 0, maxPositionPct: 1, riskPerTradePct: 0.05 };
const BASE = { name: 'breakout', breakoutEntry: 20, breakoutExit: 10, breakoutTrend: 0, cooldownCandles: 0, signalExit: 'ignore' };
const candles = (closes) => closes.map((c, i) => ({ timestamp: 1_700_000_000_000 + i * 3_600_000, open: c, high: c, low: c, close: c, volume: 1 }));

test('backtest: a sharp-drop "sell" leaves on the drop; off rides it down to the stop', () => {
  const data = candles([...Array(30).fill(100), 101, 102, 103, 97, 96, 95, 94, 93, 92, 91]);
  const on = runBacktest(data, { strategy: { ...BASE, sharpDrop: 'sell', dropPct: 3, dropMinutes: 60 }, risk: RISK, timeframe: '1h' });
  const off = runBacktest(data, { strategy: BASE, risk: RISK, timeframe: '1h' });
  const exitOf = (r) => r.trades[0]; // round trips: entryPrice, exitPrice, reason
  assert.ok(exitOf(on), 'sold');
  assert.ok(!exitOf(off) || exitOf(off).exitPrice < exitOf(on).exitPrice, 'off: out later and lower, or still in');
});

test('backtest: a buy signal while holding with "breakEven" raises the stop', () => {
  // a breakout, then higher highs (buy signals while holding), then a fall: the raised stop sells near the entry
  const data = candles([...Array(30).fill(100), 101, 103, 105, 107, 100, 95, 90, 85, 80, 79]);
  const fees = { ...RISK, feePct: 0.001 };
  const be = runBacktest(data, { strategy: { ...BASE, buyAgain: 'breakEven' }, risk: fees, timeframe: '1h' });
  const no = runBacktest(data, { strategy: BASE, risk: fees, timeframe: '1h' });
  const exitOf = (r) => r.trades[0]; // round trips: entryPrice, exitPrice, reason
  assert.ok(exitOf(be), 'stopped out');
  assert.ok(!exitOf(no) || exitOf(be).exitPrice > exitOf(no).exitPrice, `raised stop sells higher (${exitOf(be)?.exitPrice} vs ${exitOf(no)?.exitPrice})`);
});
