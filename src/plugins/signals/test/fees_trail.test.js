// The "profit covers the fees" watch (feesTrail, 2.7.0): a trailing stop once the price is past the break-even.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../signals.js';
import { DEFAULTS } from '../options.js';

const at = (price, params, { short = false, breakEven = 100.4 } = {}) =>
  decide({ event: 'candle', position: { entry: 100, openedAt: 1, short }, price, closes: [100, 100, price], tfMs: 60000, breakEven, params, now: 2 });

test('off by default, with a 0.5% distance', () => {
  assert.equal(DEFAULTS.feesTrail, 'off');
  assert.equal(at(110, {}), null);
  assert.ok(DEFAULTS.feesTrailPct > 0);
});

test('past the break-even: a stop at the distance from the price, marked as a trailing start', () => {
  const a = at(110, { feesTrail: 'trail', feesTrailPct: 1 });
  assert.equal(a.action, 'stop');
  assert.ok(Math.abs(a.stop - 108.9) < 1e-9);
  assert.equal(a.trail, true);
  assert.equal(a.signal, 'feesCovered');
  assert.match(a.reason, /trailing stop 1\.00% from the price/);
});

test('nothing before the fees are covered, or without a known break-even', () => {
  assert.equal(at(100.2, { feesTrail: 'trail', feesTrailPct: 1 }), null);
  assert.equal(at(110, { feesTrail: 'trail', feesTrailPct: 1 }, { breakEven: null }), null);
});

test('a short: covered below the break-even, the stop above the price', () => {
  const a = at(90, { feesTrail: 'trail', feesTrailPct: 1 }, { short: true, breakEven: 99.6 });
  assert.ok(Math.abs(a.stop - 90.9) < 1e-9);
  assert.equal(at(99.8, { feesTrail: 'trail' }, { short: true, breakEven: 99.6 }), null);
});

test('asked last: a selling watch that fires goes first', () => {
  const closes = [...Array(20).fill(100), 120, 116]; // a 3.3% drop, still past the break-even
  const a = decide({ event: 'candle', position: { entry: 100, openedAt: 1 }, price: 116, closes, tfMs: 60000, breakEven: 100.4, params: { feesTrail: 'trail', sharpDrop: 'sell', dropPct: 3, dropMinutes: 1 }, now: 2 });
  assert.equal(a.signal, 'drop');
});
