import test from 'node:test';
import assert from 'node:assert/strict';
import { recentTrend } from '../src/utils/trend.js';
import PaperExecutor from '../src/executor/paper.js';

test('recent trend: slope per minute, change over the window, direction', () => {
  const t = recentTrend([100, 101, 102, 103, 104], 105, 5 * 60_000);
  assert.equal(t.dir, 'up');
  assert.ok(Math.abs(t.pct - 0.05) < 1e-12);
  assert.ok(Math.abs(t.perMin - 0.2) < 1e-12, '1 per 5-minute candle = 0.2 per minute');
  assert.equal(t.minutes, 25);
  assert.equal(recentTrend([100, 99, 98], 97, 60_000).dir, 'down');
  assert.equal(recentTrend([100, 100.01, 100], 100.02, 60_000).dir, 'flat');
  assert.equal(recentTrend([100], 101, 60_000), null, 'too few prices');
  assert.equal(recentTrend([100, 101, 102], 103, 0), null);
  assert.equal(recentTrend(Array.from({ length: 50 }, (_, i) => 100 + i), 150, 60_000).minutes, 12, 'last 12 candles + now');
});

test('positions keep the lowest price since the buy (Orbit card min)', () => {
  const ex = new PaperExecutor(10_000, { feePct: 0, slippagePct: 0 });
  ex.open('X', 100, { qty: 1, stopLossPct: 0.1 });
  assert.equal(ex.positions.X.lowest, 100);
  ex.markToMarket('X', { open: 100, high: 101, low: 97, close: 98, timestamp: 1 });
  ex.markToMarket('X', { open: 98, high: 104, low: 99, close: 103, timestamp: 2 });
  assert.equal(ex.positions.X.lowest, 97);
  assert.equal(ex.positions.X.highest, 104);
});
