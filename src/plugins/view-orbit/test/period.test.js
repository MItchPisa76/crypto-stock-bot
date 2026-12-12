// Short / long period of the Orbit: saved values checked, which orbits a choice draws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { longHoursOf, longTurnText, orbitsFor, periodOf } from '../ui/orbit.js';

test('orbit period: short by default, unknown values fall back to short', () => {
  assert.equal(periodOf(undefined), 'short');
  assert.equal(periodOf('long'), 'long');
  assert.equal(periodOf('both'), 'both');
  assert.equal(periodOf('month'), 'short');
});

test('orbit period: both draws the short and the long orbit, side by side', () => {
  assert.deepEqual(orbitsFor('both'), ['short', 'long']);
  assert.deepEqual(orbitsFor('long'), ['long']);
  assert.deepEqual(orbitsFor('x'), ['short']);
});

test('orbit period: one turn of the long orbit is 1 h, 4 h, 1 day (default) or 1 week', () => {
  assert.equal(longHoursOf('4'), 4);
  assert.equal(longHoursOf(168), 168);
  assert.equal(longHoursOf('5'), 24);
  assert.equal(longHoursOf(null), 24);
  assert.equal(longTurnText(24), '1 day');
  assert.equal(longTurnText(168), '1 week');
});
