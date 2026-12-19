import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-strat-${process.pid}.json`);

const { strategySignal, warmupFor, resolveStrategy, describeStrategy, indicatorLines, STRATEGY_NAMES } = await import('../src/strategy/index.js');
const { compareStrategies, compareInWorker } = await import('../src/backtest/compare.js');
const { generateSynthetic } = await import('../src/backtest/data.js');
const { default: Trader } = await import('../src/trader.js');
const { parseAsset, parseAssets, getAssetParams } = await import('../src/assets.js');
const { snapshotSettings, restoreSettings, setStrategyOverride, getSettings } = await import('../src/settings.js');

const flat = (n, v = 100) => Array.from({ length: n }, () => v);

test('registry: names, defaults, unknown names fall back to crossover', () => {
  assert.deepEqual(STRATEGY_NAMES, ['crossover', 'breakout', 'dip', 'trend-pullback', 'squeeze', 'bias', 'hold']);
  assert.equal(resolveStrategy({ name: 'nope' }).name, 'crossover');
  assert.equal(resolveStrategy({ name: 'dip' }).p.dipBuyBelow, 10);
  assert.equal(warmupFor({ name: 'breakout', breakoutEntry: 20, breakoutExit: 10, breakoutTrend: 0 }), 22);
  assert.equal(warmupFor({ name: 'dip', dipTrend: 200, dipExitPeriod: 5, dipRsiPeriod: 2 }), 201);
  assert.deepEqual(describeStrategy({ name: 'breakout', breakoutEntry: 20, breakoutExit: 10 }).lines, ['Low of 10', 'High of 20']);
  assert.equal(describeStrategy({ name: 'dip' }).label, 'Buy dips');
});

test('breakout: buys a new high, sells a new low, respects the trend filter', () => {
  const s = { name: 'breakout', breakoutEntry: 20, breakoutExit: 10, breakoutTrend: 0 };
  assert.equal(strategySignal(flat(5), s, { inPosition: false }), 'hold'); // not enough candles
  assert.equal(strategySignal([...flat(30), 100], s, { inPosition: false }), 'hold'); // equal is not a breakout
  assert.equal(strategySignal([...flat(30), 101], s, { inPosition: false }), 'buy');
  assert.equal(strategySignal([...flat(30), 101], s, { inPosition: true }), 'hold');
  assert.equal(strategySignal([...flat(30), 99], s, { inPosition: true }), 'sell');
  // in a long downtrend a small pop above the 20-candle high is ignored with a 100-candle trend filter
  const down = Array.from({ length: 150 }, (_, i) => 300 - i);
  const pop = [...down, ...flat(25, 150), 151];
  assert.equal(strategySignal(pop, s, { inPosition: false }), 'buy');
  assert.equal(strategySignal(pop, { ...s, breakoutTrend: 100 }, { inPosition: false }), 'hold');
  const lines = indicatorLines([...flat(30), 101], s);
  assert.equal(lines.smaFast, 100);
  assert.equal(lines.smaSlow, 100);
});

test('dip: buys a sharp drop only in an uptrend, sells the bounce', () => {
  const s = { name: 'dip', dipTrend: 50, dipRsiPeriod: 2, dipBuyBelow: 10, dipSellAbove: 70, dipExitPeriod: 5 };
  const up = Array.from({ length: 80 }, (_, i) => 100 + i);
  const dipped = [...up, 170, 160]; // two sharp down closes, still above the trend
  assert.equal(strategySignal(dipped, s, { inPosition: false }), 'buy');
  const down = Array.from({ length: 80 }, (_, i) => 200 - i);
  assert.equal(strategySignal([...down, 110, 100], s, { inPosition: false }), 'hold'); // below the trend
  assert.equal(strategySignal([...dipped, 182], s, { inPosition: true }), 'sell'); // bounce
  assert.equal(strategySignal(dipped, s, { inPosition: true }), 'hold');
});

test('compare: every strategy on the same candles, with recent-third results and notes', () => {
  const candles = generateSynthetic({ n: 3000, timeframe: '1h', seed: 7 });
  const c = compareStrategies(candles, { timeframe: '1h', symbol: 'X/USD', assetType: 'crypto', startingEquity: 10_000, strategy: {}, risk: {} });
  assert.equal(c.mode, 'compare');
  assert.equal(c.candles, 3000);
  assert.deepEqual(c.rows.map(r => r.name), STRATEGY_NAMES);
  for (const r of c.rows) {
    assert.ok(Number.isFinite(r.metrics.totalReturnPct));
    assert.ok(Number.isFinite(r.recent.totalReturnPct));
    assert.ok(r.equityCurve.length <= 301);
  }
  if (c.best) {
    const b = c.rows.find(r => r.name === c.best);
    assert.ok(b.metrics.totalReturnPct > 0 && b.metrics.trades >= 5);
  }
  assert.ok(c.notes.some(n => /own settings, position signals included/.test(n)));
});

test('compare: buy and hold is a full row (same return as before, worst drop, recent third, curve)', () => {
  const candles = generateSynthetic({ n: 1500, timeframe: '1h', seed: 11 });
  const c = compareStrategies(candles, { timeframe: '1h', symbol: 'X/USD', assetType: 'crypto', startingEquity: 10_000, strategy: {}, risk: { feePct: 0.001 } });
  const b = c.benchmark;
  assert.equal(b.name, 'buyhold');
  assert.ok(Math.abs(b.metrics.totalReturnPct - c.buyHoldReturnPct) < 1e-9);
  assert.ok(Math.abs(b.metrics.maxDrawdownPct - c.rows[0].metrics.buyHoldMaxDrawdownPct) < 1e-9);
  assert.equal(b.metrics.trades, 1);
  const from = Math.floor((1500 * 2) / 3);
  const expectRecent = (candles[1499].close / candles[from].open) * 0.999 ** 2 - 1;
  assert.ok(Math.abs(b.recent.totalReturnPct - expectRecent * 100) < 1e-9);
  assert.ok(b.equityCurve.length > 100 && b.equityCurve.length <= 301);
  assert.ok(Number.isFinite(b.metrics.sharpe));
  assert.ok(!c.rows.some(r => r.name === 'buyhold')); // never offered as a strategy to use
});

test('compare: each row lists its sales (time, profit) and buy and hold one sale at the end', () => {
  const candles = generateSynthetic({ n: 1500, timeframe: '1h', seed: 11 });
  const c = compareStrategies(candles, { timeframe: '1h', symbol: 'X/USD', assetType: 'crypto', startingEquity: 10_000, strategy: {}, risk: { feePct: 0.001 } });
  for (const r of c.rows) {
    assert.equal(r.closed.length, r.metrics.trades);
    const sum = r.closed.reduce((s, t) => s + t.pnl, 0);
    assert.ok(Math.abs(sum - r.metrics.totalReturnPct * 100) < 0.05 * r.closed.length + 1e-6, `${r.name}: the sales add up to the result`);
    assert.ok(r.closed.every((t, i) => Number.isFinite(t.time) && (i === 0 || t.time >= r.closed[i - 1].time)));
  }
  assert.equal(c.benchmark.closed.length, 1);
  assert.equal(c.benchmark.closed[0].time, candles[1499].timestamp);
  assert.ok(Math.abs(c.benchmark.closed[0].pnl - c.benchmark.metrics.totalReturnPct * 100) < 0.01);
});

test('compare in a worker gives the same result', async () => {
  const candles = generateSynthetic({ n: 1500, timeframe: '1h', seed: 2 });
  const opts = { timeframe: '1h', symbol: 'X/USD', assetType: 'crypto', startingEquity: 10_000, strategy: {}, risk: {} };
  const a = compareStrategies(candles, opts);
  const b = await compareInWorker(candles, opts);
  assert.deepEqual(b.rows.map(r => r.metrics.totalReturnPct), a.rows.map(r => r.metrics.totalReturnPct));
});

test('strategy per asset: dashboard choice wins, is saved and restored, and can be reset', () => {
  const a = parseAsset('kraken:ETH/USD');
  assert.equal(getAssetParams(a).strategy.name, 'crossover');
  setStrategyOverride(a.id, 'breakout');
  assert.equal(getAssetParams(a).strategy.name, 'breakout');
  assert.equal(getAssetParams(parseAsset('kraken:SOL/USD')).strategy.name, 'crossover');
  assert.throws(() => setStrategyOverride(a.id, 'martingale'), /one of/);
  const snap = snapshotSettings();
  setStrategyOverride(a.id, null);
  assert.equal(getAssetParams(a).strategy.name, 'crossover');
  restoreSettings({ ...snap, strategies: { ...snap.strategies, 'x:Y': 'bogus' } });
  assert.equal(getSettings().strategies[a.id], 'breakout');
  assert.equal(getSettings().strategies['x:Y'], undefined);
  setStrategyOverride(a.id, null);
});

test('switching strategy while running keeps the position, drops stale orders and updates the status', async (ctx) => {
  const t = new Trader({ assets: parseAssets(['binance:BTC/USDT', 'kraken:SOL/USD']), demo: true });
  await t.start();
  ctx.after(() => t.stop()); // also when a check fails: a running feed would keep the file from ending
  const id = 'binance:BTC/USDT';
  t.executor.open(id, t.state[id].lastPrice, { qty: 0.01, stopLossPct: 0.5 });
  t.pending.set('p1', { id: 'p1', symbol: id, side: 'buy' });
  t.pending.set('p2', { id: 'p2', symbol: 'kraken:SOL/USD', side: 'buy' });

  assert.equal(await t.setStrategy(id, 'dip'), 'dip');
  assert.ok(t.executor.getPosition(id), 'position kept');
  assert.ok(!t.pending.has('p1') && t.pending.has('p2'));
  assert.ok(t.state[id].feed, 'feed restarted');
  const st = t.getStatus(id);
  assert.equal(st.strategy.name, 'dip');
  assert.deepEqual(st.strategy.lines, ['SMA 5', 'EMA 200 trend']);
  assert.equal(t.getStatus('kraken:SOL/USD').strategy.name, 'crossover');
  // each asset in the status names its own strategy's two lines (the Orbit's average buttons and cards)
  const lines = Object.fromEntries(st.symbols.map((x) => [x.symbol, x.lines]));
  assert.deepEqual(lines[id], ['SMA 5', 'EMA 200 trend']);
  assert.deepEqual(lines['kraken:SOL/USD'], t.getStatus('kraken:SOL/USD').strategy.lines);

  await assert.rejects(() => t.setStrategy(id, 'nope'), /one of/);
  assert.equal(t.getStatus(id).strategy.name, 'dip');
  await assert.rejects(() => t.setStrategy('binance:XRP/USDT', 'dip'), /Unknown asset/);

  await t.setStrategy(id, null);
  assert.equal(t.getStatus(id).strategy.name, 'crossover');
  t.stop();
});
