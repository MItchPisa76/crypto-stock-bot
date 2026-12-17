// Strategies that trade by the clock (strategy-bias) get, with each question, the candle's close time, the asset,
// when the position opened and which side is asked about. The other strategies ignore these fields.
import test from 'node:test';
import assert from 'node:assert/strict';

await import('../src/strategy/index.js');
const { registerStrategy } = await import('../src/strategy/registry.js');
const { entrySignal, positionSignal } = await import('../src/strategy/direction.js');
const { runBacktest } = await import('../src/backtest/engine.js');

const seen = [];
registerStrategy('when-probe', {
  label: 'Probe', defaults: {}, options: [], warmup: () => 2, lines: () => ({ smaFast: null, smaSlow: null, rsi: null }), lineLabels: () => [],
  // buy on the 5th question while flat, sell 3 questions later
  signal: (closes, p, ctx) => { seen.push(ctx); return !ctx.inPosition && closes.length === 5 ? 'buy' : ctx.inPosition && closes.length === 8 ? 'sell' : 'hold'; },
});

test('entrySignal / positionSignal pass the time, the asset, the open time and the side', () => {
  seen.length = 0;
  const when = { time: 123, asset: { id: 'x:Y', type: 'stock' }, openedAt: null };
  entrySignal([1, 2], { name: 'when-probe' }, 'both', when);
  assert.deepEqual(seen.map((c) => [c.side, c.inPosition, c.time, c.asset.id]), [['long', false, 123, 'x:Y'], ['short', true, 123, 'x:Y']]);
  seen.length = 0;
  positionSignal([1, 2], { name: 'when-probe' }, { short: true }, { ...when, openedAt: 50 });
  assert.deepEqual([seen[0].side, seen[0].inPosition, seen[0].openedAt], ['short', false, 50]);
  seen.length = 0;
  entrySignal([1, 2], { name: 'when-probe' });
  assert.deepEqual(seen.map((c) => c.side), ['long'], 'no when given: still asked, as before');
});

test('backtest: the time is the candle close, the asset defaults to the symbol and type, openedAt once in a position', () => {
  seen.length = 0;
  const H = 3_600_000;
  const t0 = Date.UTC(2026, 0, 5);
  const candles = Array.from({ length: 12 }, (_, i) => ({ timestamp: t0 + i * H, open: 100, high: 100, low: 100, close: 100, volume: 1 }));
  const r = runBacktest(candles, { strategy: { name: 'when-probe' }, timeframe: '1h', symbol: 'alpaca:SPY', assetType: 'stock', risk: { feePct: 0, slippagePct: 0, stopLossPct: 0.5, takeProfitPct: 0, trailingStopPct: 0 } });
  const first = seen.find((c) => c.time);
  assert.equal((first.time - t0) % H, 0);
  assert.ok(seen.every((c) => c.time > t0), 'close time = candle open + candle length');
  assert.deepEqual(first.asset, { id: 'alpaca:SPY', type: 'stock' });
  const held = seen.find((c) => c.inPosition && c.side === 'long');
  assert.ok(held.openedAt > 0, 'a position: when it opened');
  assert.equal(r.trades.length, 1);
});
