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

// "Narrow it near the take-profit": the distance shrinks from feesTrailPct at the break-even to feesTrailEndPct at the take-profit.
import { trailDistance } from '../signals.js';

const near = (price, extra = {}, { short = false, breakEven = 100, takeProfit = 110 } = {}) =>
  decide({ event: 'candle', position: { entry: 99.6, openedAt: 1, short, takeProfit }, price, closes: [100, 100, price], tfMs: 60000, breakEven, params: { feesTrail: 'trail', feesTrailPct: 1, feesTrailNarrow: true, feesTrailEndPct: 0.3, ...extra }, now: 2 });

test('narrowing is off by default: the same distance all the way', () => {
  assert.equal(DEFAULTS.feesTrailNarrow, false);
  const a = decide({ event: 'candle', position: { entry: 99.6, openedAt: 1, takeProfit: 110 }, price: 109, closes: [100, 100, 109], tfMs: 60000, breakEven: 100, params: { feesTrail: 'trail', feesTrailPct: 1 }, now: 2 });
  assert.ok(Math.abs(a.stop - 109 * 0.99) < 1e-9);
});

test('the distance shrinks in proportion between the break-even and the take-profit', () => {
  assert.equal(trailDistance(1, 0.3, { price: 100, breakEven: 100, takeProfit: 110 }), 1);
  assert.ok(Math.abs(trailDistance(1, 0.3, { price: 105, breakEven: 100, takeProfit: 110 }) - 0.65) < 1e-9);
  assert.ok(Math.abs(trailDistance(1, 0.3, { price: 110, breakEven: 100, takeProfit: 110 }) - 0.3) < 1e-9);
  assert.ok(Math.abs(trailDistance(1, 0.3, { price: 125, breakEven: 100, takeProfit: 110 }) - 0.3) < 1e-9, 'past the take-profit: the end distance');
  assert.equal(trailDistance(1, 0.3, { price: 105, breakEven: 100, takeProfit: null }), 1, 'no take-profit: unchanged');
  assert.equal(trailDistance(1, 2, { price: 110, breakEven: 100, takeProfit: 110 }), 1, 'never wider than the trailing distance');
});

test('the stop follows that distance, and says so', () => {
  const a = near(105);
  assert.ok(Math.abs(a.stop - 105 * (1 - 0.0065)) < 1e-9);
  assert.match(a.reason, /0\.65% from the price, narrowed near the take-profit/);
  assert.doesNotMatch(near(100).reason, /narrowed/);
  assert.ok(Math.abs(near(110).stop - 110 * 0.997) < 1e-9);
});

test('a short is mirrored: its take-profit is below', () => {
  const a = near(95, {}, { short: true, breakEven: 100, takeProfit: 90 });
  assert.ok(Math.abs(a.stop - 95 * 1.0065) < 1e-9);
});
