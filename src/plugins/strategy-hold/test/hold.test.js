import test from 'node:test';
import assert from 'node:assert/strict';
import { holdSignal } from '../hold.js';

const H = 3600_000;

test('buys when flat, holds when in a position, waits with no prices', () => {
  assert.equal(holdSignal([100], {}, { inPosition: false }), 'buy');
  assert.equal(holdSignal([100, 90, 80], {}, { inPosition: true }), 'hold');
  assert.equal(holdSignal([], {}, { inPosition: false }), 'hold');
  // asked about a short (trade-cfd): it never sells, so it never opens one
  assert.equal(holdSignal([100], {}, { inPosition: false, side: 'short' }), 'buy');
});

function candles(prices) {
  const t0 = Date.UTC(2026, 0, 5);
  return prices.map((p, i) => ({ timestamp: t0 + i * H, open: p, high: p, low: p, close: p, volume: 1 }));
}

test('backtest: one trade held to the end when nothing closes it', async () => {
  await import('../../../strategy/index.js');
  const { runBacktest } = await import('../../../backtest/engine.js');
  const up = Array.from({ length: 200 }, (_, i) => 100 + i * 0.1);
  const risk = { feePct: 0, slippagePct: 0, stopLossPct: 0.05, takeProfitPct: 0, trailingStopPct: 0, maxDailyLossPct: 0, maxDrawdownPct: 0 };
  const r = runBacktest(candles(up), { strategy: { name: 'hold' }, timeframe: '1h', risk });
  assert.equal(r.trades.length, 1);
  assert.notEqual(r.trades[0].reason, 'signal', 'never sold by a signal');
  assert.ok(r.trades[0].pnl > 0);
});

test('backtest: after the stop-loss it stays out (the core re-entry rule)', async () => {
  const { runBacktest } = await import('../../../backtest/engine.js');
  const prices = [...Array(20).fill(100), ...Array(20).fill(90), ...Array(20).fill(95)];
  const risk = { feePct: 0, slippagePct: 0, stopLossPct: 0.05, takeProfitPct: 0, trailingStopPct: 0, maxDailyLossPct: 0, maxDrawdownPct: 0 };
  const r = runBacktest(candles(prices), { strategy: { name: 'hold' }, timeframe: '1h', risk });
  assert.equal(r.trades.length, 1, 'no second buy: the buy signal never went away');
  assert.match(r.trades[0].reason, /stop/);
  assert.equal(r.trades[0].exitTime, candles(prices)[20].timestamp, 'closed by the stop when the price fell, not at the end');
});
