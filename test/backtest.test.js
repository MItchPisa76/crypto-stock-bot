import test from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest } from '../src/backtest/engine.js';
import { computeMetrics, maxDrawdown, toRoundTrips } from '../src/backtest/metrics.js';
import { expandGrid, parseGrid, walkForward, applyParams } from '../src/backtest/optimize.js';
import { generateSynthetic, cleanCandles, countGaps } from '../src/backtest/data.js';

const NO_COST = { feePct: 0, slippagePct: 0, takeProfitPct: 0, stopLossPct: 0.5, maxDailyLossPct: 0, maxDrawdownPct: 0, maxPositionPct: 1, riskPerTradePct: 0.05 };
const strat = { type: 'sma', fastPeriod: 3, slowPeriod: 6, trendPeriod: 0, rsiBuyMax: 100, rsiExit: 0, exitOnCross: true, cooldownCandles: 0 };
const candlesFrom = (closes, tf = 3_600_000) => closes.map((c, i) => ({
  timestamp: 1_700_000_000_000 + i * tf, open: i ? closes[i - 1] : c, high: Math.max(c, i ? closes[i - 1] : c), low: Math.min(c, i ? closes[i - 1] : c), close: c, volume: 1,
}));
// falling then rising then falling: one bullish and one bearish cross
const zig = () => { const a = []; let p = 100; for (let i = 0; i < 30; i++) a.push(p -= 1); for (let i = 0; i < 30; i++) a.push(p += 1.5); for (let i = 0; i < 30; i++) a.push(p -= 1.5); return a; };

test('orders fill at the NEXT candle open, never at the signal candle', () => {
  const candles = candlesFrom(zig());
  const res = runBacktest(candles, { strategy: strat, risk: NO_COST });
  assert.ok(res.trades.length >= 1);
  const t = res.trades[0];
  const entryIdx = candles.findIndex(c => c.timestamp === t.entryTime);
  assert.ok(entryIdx > 0);
  assert.equal(t.entryPrice, candles[entryIdx].open); // fill at that candle's open (no slippage here)
});

test('no look-ahead: results on a prefix equal the same prefix of the full run', () => {
  const candles = candlesFrom(zig());
  const full = runBacktest(candles, { strategy: strat, risk: NO_COST });
  const k = 70;
  const part = runBacktest(candles.slice(0, k), { strategy: strat, risk: NO_COST });
  for (let i = 0; i < k - 1; i++) assert.equal(part.equityCurve[i].equity, full.equityCurve[i].equity);
});

test('fees and slippage reduce the result', () => {
  const candles = candlesFrom(zig());
  const free = runBacktest(candles, { strategy: strat, risk: NO_COST });
  const costly = runBacktest(candles, { strategy: strat, risk: { ...NO_COST, feePct: 0.002, slippagePct: 0.001 } });
  assert.ok(costly.metrics.finalEquity < free.metrics.finalEquity);
});

test('flat prices: no trades, equity unchanged', () => {
  const res = runBacktest(candlesFrom(Array(100).fill(100)), { strategy: strat, risk: NO_COST });
  assert.equal(res.metrics.trades, 0);
  assert.equal(res.metrics.totalReturnPct, 0);
});

test('open position at the end is closed (end-of-test) and counted', () => {
  const up = []; let p = 100; for (let i = 0; i < 30; i++) up.push(p -= 1); for (let i = 0; i < 20; i++) up.push(p += 2);
  const res = runBacktest(candlesFrom(up), { strategy: strat, risk: NO_COST });
  assert.equal(res.trades[res.trades.length - 1].reason, 'end-of-test');
});

test('tradeFrom: warm-up candles are not traded or measured', () => {
  const candles = candlesFrom(zig());
  const res = runBacktest(candles, { strategy: strat, risk: NO_COST, tradeFrom: 50 });
  assert.equal(res.equityCurve.length, candles.length - 50);
  assert.ok(res.trades.every(t => t.entryTime >= candles[50].timestamp));
});

test('metrics: drawdown, profit factor, win rate', () => {
  assert.ok(Math.abs(maxDrawdown([100, 120, 90, 130]) - 0.25) < 1e-9);
  const trips = toRoundTrips([
    { side: 'buy', symbol: 'X', price: 100, time: 1, leverage: 1 }, { side: 'sell', symbol: 'X', price: 110, qty: 1, pnl: 10, reason: 'signal', time: 2 },
    { side: 'buy', symbol: 'X', price: 100, time: 3, leverage: 1 }, { side: 'sell', symbol: 'X', price: 95, qty: 1, pnl: -5, reason: 'stop-loss', time: 4 },
  ]);
  const eq = [100, 110, 105].map((e, i) => ({ t: i * 86_400_000, equity: e }));
  const m = computeMetrics({ equityCurve: eq, roundTrips: trips, candles: [], timeframe: '1d', startingEquity: 100 });
  assert.equal(m.trades, 2);
  assert.equal(m.winRatePct, 50);
  assert.equal(m.profitFactor, 2);
  assert.ok(m.warnings.some(w => w.includes('only 2 trades')));
});

test('grid: parse, expand, skip fast>=slow, apply to strategy/risk', () => {
  const g = parseGrid('fastPeriod=5,9;slowPeriod=9,21;stopLossPct=0.02,0.04;type=sma');
  assert.deepEqual(g.type, ['sma']);
  const combos = expandGrid(g);
  assert.equal(combos.length, 6); // (5,9)(5,21)(9,21) x 2 stops ; (9,9) skipped
  const o = applyParams({ strategy: { a: 1 }, risk: { b: 2 } }, { fastPeriod: 5, stopLossPct: 0.1 });
  assert.equal(o.strategy.fastPeriod, 5);
  assert.equal(o.risk.stopLossPct, 0.1);
  assert.throws(() => parseGrid('bogus=1,2'), /Unknown grid parameter/);
});

test('walk-forward: test windows are consecutive, never overlap training, and are unseen', () => {
  const candles = generateSynthetic({ n: 2400, timeframe: '1h', seed: 3 });
  const wf = walkForward(candles, {
    grid: { fastPeriod: [5, 9], slowPeriod: [21, 34] }, trainBars: 800, testBars: 400, minTrades: 1,
    baseOpts: { timeframe: '1h', strategy: {}, risk: { maxDrawdownPct: 0, maxDailyLossPct: 0 } },
  });
  assert.equal(wf.folds.length, 4);
  for (let i = 0; i < wf.folds.length; i++) {
    const f = wf.folds[i];
    assert.ok(f.trainTo < f.testFrom);
    if (i > 0) assert.equal(f.testFrom, wf.folds[i - 1].testTo + 3_600_000); // consecutive
    // out-of-sample trades happen only inside the test window
    assert.ok(f.oosTrades.every(t => t.entryTime >= f.testFrom && t.exitTime <= f.testTo));
  }
  assert.equal(wf.summary.folds, 4);
});

test('data helpers: cleaning and gap counting', () => {
  const k = (timestamp, open = 1) => ({ timestamp, open, high: 1, low: 1, close: 1 });
  const clean = cleanCandles([k(3), k(1), k(1), k(2, 0)]);
  assert.deepEqual(clean.map(x => x.timestamp), [1, 3]); // sorted, deduplicated, invalid price dropped
  const H = 3_600_000;
  assert.equal(countGaps([k(0), k(H), k(3 * H)], '1h'), 1); // the 2h candle is missing
});
