// Paper raises its trailing stop in the same 0.2% steps as the real-money desk moves its exchange stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { steppedTrail, activeStop, TRAIL_STEP } from '../src/risk/stops.js';
import { activeStop as shownStop } from '../client/src/stops.js';
import PaperExecutor from '../src/executor/paper.js';

const candle = (high, low = high, close = high) => ({ open: close, high, low, close, timestamp: Date.now() });

test('steppedTrail: moves only when the new level beats the stop in force by 0.2%', () => {
  const p = { trailingStopPct: 0.1, stop: 90, highest: 100 }; // plain level 90 = the stop: no move
  assert.equal(steppedTrail(p), null);
  p.highest = 100.1; // 90.09 < 90 x 1.002
  assert.equal(steppedTrail(p), null);
  p.highest = 101; // 90.9 > 90.18
  assert.ok(Math.abs(steppedTrail(p) - 90.9) < 1e-9);
  p.trailStop = 90.9;
  p.highest = 101.1; // 90.99 < 90.9 x 1.002
  assert.equal(steppedTrail(p), 90.9);
  assert.equal(steppedTrail({ trailingStopPct: 0, highest: 120 }), null, 'no trailing stop');
  assert.equal(TRAIL_STEP, 0.002);
});

test('steppedTrail: a short is the mirror, moving down in 0.2% steps', () => {
  const p = { short: true, trailingStopPct: 0.1, stop: 110, lowest: 100 };
  assert.equal(steppedTrail(p), null, '110 = the stop');
  p.lowest = 99; // 108.9 < 110 x 0.998
  assert.ok(Math.abs(steppedTrail(p) - 108.9) < 1e-9);
  p.trailStop = 108.9;
  p.lowest = 98.95; // 108.845 > 108.9 x 0.998
  assert.equal(steppedTrail(p), 108.9);
});

test('paper executor: the trailing stop it sells at moves in 0.2% steps', () => {
  const ex = new PaperExecutor(10000, { feePct: 0 });
  ex.open('X', 100, { qty: 1, stopLossPct: 0.05, trailingStopPct: 0.05 });
  const pos = ex.positions.X;
  ex.markToMarket('X', candle(110));
  const level = pos.trailStop;
  assert.ok(Math.abs(level - 104.5) < 1e-9);
  ex.markToMarket('X', candle(110.1)); // 104.595 < 104.5 x 1.002: stays
  assert.equal(pos.trailStop, level);
  // a fall to 104.55 is above the stepped level, so the position stays open (the plain level would be 104.595)
  assert.equal(ex.markToMarket('X', candle(110.1, 104.55, 104.6)), null);
  assert.ok(ex.positions.X);
  const trade = ex.markToMarket('X', candle(105, 104.4, 104.4));
  assert.equal(trade.reason, 'trailing-stop');
});

test('the shown stop follows the same steps (core and dashboard copy)', () => {
  const ex = new PaperExecutor(10000, { feePct: 0 });
  ex.open('X', 100, { qty: 1, stopLossPct: 0.05, trailingStopPct: 0.05 });
  ex.markToMarket('X', candle(110));
  ex.markToMarket('X', candle(110.1));
  const pos = ex.positions.X;
  for (const show of [activeStop, shownStop]) {
    const s = show(pos);
    assert.equal(s.kind, 'trailing-stop');
    assert.ok(Math.abs(s.price - 104.5) < 1e-9);
  }
  const plain = { ...pos, trailStop: undefined }; // older save or real money: the plain level
  assert.ok(Math.abs(activeStop(plain).price - 110.1 * 0.95) < 1e-9);
  assert.ok(Math.abs(shownStop(plain).price - 110.1 * 0.95) < 1e-9);
});
