import test from 'node:test';
import assert from 'node:assert/strict';
import { trendPullbackSignal, trendSetup, efficiencyRatio, DEFAULTS } from '../trend-pullback.js';

// Small periods so the made-up series stay short.
const p = { ...DEFAULTS, tpTrend: 30, tpSlope: 5, tpFast: 5, tpRsi: 5, tpErPeriod: 20, tpLookback: 5, tpDip: 35, tpBand: 0.5, tpMinEr: 0.25 };

// A steady rise of 1 a candle, then a 3-candle pullback, then a bounce.
const rise = Array.from({ length: 60 }, (_, i) => 100 + i);
const pullback = [...rise, 156, 153, 151];
const bounce = [...pullback, 156, 160];
const mirror = (a) => a.map((v) => 400 - v); // the same path upside down

test('efficiency ratio: 1 for a straight line, near 0 for back and forth', () => {
  assert.equal(efficiencyRatio(rise, 20), 1);
  const chop = Array.from({ length: 41 }, (_, i) => (i % 2 ? 101 : 99));
  assert.ok(efficiencyRatio(chop, 20) < 0.1);
  assert.equal(efficiencyRatio([1, 2], 20), null);
});

test('uptrend: no buy while chasing the rise or during the pullback, a buy once it bounces', () => {
  assert.equal(trendPullbackSignal(rise, p), 'hold', 'no pullback yet: no chase');
  assert.equal(trendPullbackSignal(pullback, p), 'hold', 'still falling: under the fast EMA');
  assert.equal(trendSetup(bounce, p), 'up');
  assert.equal(trendPullbackSignal(bounce, p), 'buy');
  assert.equal(trendPullbackSignal(bounce, p, { inPosition: true }), 'hold', 'a long is kept');
});

test('downtrend is the mirror: a sell after the bounce up has ended (opens a short in "long and short")', () => {
  const down = mirror(bounce);
  assert.equal(trendSetup(down, p), 'down');
  assert.equal(trendPullbackSignal(down, p, { inPosition: true }), 'sell');
  assert.equal(trendPullbackSignal(down, p, { inPosition: false }), 'hold', 'never a buy in a downtrend');
});

test('sideways market: no trade either way, and too few candles: hold', () => {
  const chop = Array.from({ length: 80 }, (_, i) => 100 + (i % 2 ? 2 : -2) + (i % 7) * 0.3);
  assert.equal(trendSetup(chop, p), null);
  assert.equal(trendPullbackSignal(chop, p), 'hold');
  assert.equal(trendPullbackSignal(rise.slice(0, 20), p), 'hold');
});

test('the pullback must be recent: an old dip no longer gives a buy', () => {
  const later = [...bounce, 161, 162, 163, 164, 165, 166];
  assert.equal(trendPullbackSignal(later, p), 'hold');
});
