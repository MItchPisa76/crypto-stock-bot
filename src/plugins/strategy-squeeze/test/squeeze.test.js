import test from 'node:test';
import assert from 'node:assert/strict';
import { squeezeSignal, squeezeBreakout, bandWidths, DEFAULTS } from '../squeeze.js';

// Small periods so the made-up series stay short.
const p = { ...DEFAULTS, sqPeriod: 10, sqWidth: 2, sqHistory: 40, sqQuiet: 20, sqRecent: 6, sqTrend: 20 };

// A rising, noisy market, then a quiet spell (tiny moves), then a breakout candle.
const noisy = Array.from({ length: 60 }, (_, i) => 100 + i * 0.2 + (i % 2 ? 1.5 : -1.5));
const quiet = Array.from({ length: 10 }, (_, i) => 112 + (i % 2 ? 0.05 : -0.05));
const up = [...noisy, ...quiet, 114];
const mirror = (a) => a.map((v) => 300 - v);

test('band width: wide for noise, narrow for a quiet spell', () => {
  const w = bandWidths([...noisy, ...quiet], 10, 2);
  assert.ok(w[0] > 0.03 && w[w.length - 1] < 0.005);
});

test('a breakout up out of a quiet spell, above the trend: buy; while still quiet: hold', () => {
  assert.equal(squeezeSignal([...noisy, ...quiet], p), 'hold', 'no breakout yet');
  assert.equal(squeezeBreakout(up, p), 'up');
  assert.equal(squeezeSignal(up, p), 'buy');
  assert.equal(squeezeSignal(up, p, { inPosition: true }), 'hold', 'a long is kept');
});

test('the mirror: a breakout down below the trend gives a sell (a short in "long and short"), never a buy', () => {
  const down = mirror(up);
  assert.equal(squeezeBreakout(down, p), 'down');
  assert.equal(squeezeSignal(down, p, { inPosition: true }), 'sell');
  assert.equal(squeezeSignal(down, p, { inPosition: false }), 'hold');
});

test('no squeeze before it: a big candle in a noisy market is no signal', () => {
  const jump = [...noisy, 140];
  assert.equal(squeezeBreakout(jump, p), null);
});

test('the trend filter: a breakout up below the trend EMA is skipped, unless the filter is off', () => {
  const falling = Array.from({ length: 60 }, (_, i) => 130 - i * 0.3 + (i % 2 ? 1.5 : -1.5));
  const q = Array.from({ length: 10 }, (_, i) => 110 + (i % 2 ? 0.05 : -0.05));
  const s = [...falling, ...q, 111];
  assert.equal(squeezeBreakout(s, p), null, 'under the falling EMA: no buy');
  assert.equal(squeezeBreakout(s, { ...p, sqTrend: 0 }), 'up');
});
