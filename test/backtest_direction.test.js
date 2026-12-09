import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest } from '../src/backtest/engine.js';
import { entrySignal, positionSignal } from '../src/strategy/direction.js';

// a long fall then a long rise: a trend strategy should short the fall and buy the rise
const candles = [];
let p = 100;
for (let i = 0; i < 400; i++) {
  p *= i < 200 ? 0.995 : 1.005;
  candles.push({ timestamp: i * 3_600_000, open: p, high: p * 1.002, low: p * 0.998, close: p, volume: 1 });
}
const opts = (direction) => ({ timeframe: '1h', tradeFrom: 60, direction, risk: { stopLossPct: 0.2, takeProfitPct: 0, trailingStopPct: 0 } });

test('direction long (the default) is the same run as before: no shorts', () => {
  const a = runBacktest(candles, opts(undefined));
  const b = runBacktest(candles, opts('long'));
  assert.deepEqual(a.trades, b.trades);
  assert.ok(a.trades.every(t => !t.short));
});

test('direction short trades only shorts and gains on the fall; both trades each way', () => {
  const s = runBacktest(candles, opts('short'));
  assert.ok(s.trades.length > 0);
  assert.ok(s.trades.every(t => t.short));
  assert.ok(s.trades[0].pnl > 0, 'the first short rides the fall');
  assert.ok(s.trades[0].pnlPct > 0);
  const both = runBacktest(candles, opts('both'));
  assert.ok(both.trades.some(t => t.short) && both.trades.some(t => !t.short));
});

test('direction rules: a short opens on the strategy\'s sell and closes on its buy', () => {
  const down = Array.from({ length: 80 }, (_, i) => 100 - i * 0.5);
  const up = [...down, ...Array.from({ length: 12 }, (_, i) => 61 + i * 2)]; // a fall, then a sharp turn up: the averages cross
  const s = { name: 'crossover', fastPeriod: 5, slowPeriod: 20, entryWindow: 50, minGap: 0, trendPeriod: 0, rsiBuyMax: 100, rsiExit: 0, exitOnCross: true };
  assert.equal(entrySignal(down, s, 'long'), null, 'long only never shorts');
  assert.equal(entrySignal(down, s, 'short'), 'short');
  assert.equal(entrySignal(up, s, 'short'), null);
  assert.equal(positionSignal(up, s, { short: true }), 'exit');
  assert.equal(positionSignal(down, s, { short: true }), 'hold');
});
