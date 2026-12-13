// The fast / slow average orbits: saved choice checked, a line read from the server points, its path ends at its value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { averagePath, averageLabels, lineSeries, normalizeAverages, point, sharedLineLabels, MIXED_LINES } from '../ui/orbit.js';

test('average orbits: both off by default, only true switches one on', () => {
  assert.deepEqual(normalizeAverages(''), { fast: false, slow: false });
  assert.deepEqual(normalizeAverages('{"fast":true,"slow":"yes"}'), { fast: true, slow: false });
  assert.deepEqual(normalizeAverages('{bad'), { fast: false, slow: false });
});

test('average orbits: one line of the strategy, from its start, values only', () => {
  const pts = [{ t: 1, price: 10, fast: 9 }, { t: 2, price: 11, slow: 8 }, { t: 3, price: 12, fast: 10, slow: 9 }];
  assert.deepEqual(lineSeries(pts, 'fast'), [{ t: 1, price: 9 }, { t: 3, price: 10 }]);
  assert.deepEqual(lineSeries(pts, 'slow', 3), [{ t: 3, price: 8 }, { t: 3, price: 9 }]); // 8 until that candle, then 9
  assert.deepEqual(lineSeries(pts, 'fast', 2), [{ t: 2, price: 9 }, { t: 3, price: 10 }]); // the value it had at the start
  assert.deepEqual(lineSeries(undefined, 'fast'), []);
});

test('average orbits: the path runs along the circle and ends at the latest value', () => {
  const series = [{ t: 0, price: 100 }, { t: 30_000, price: 101 }, { t: 60_000, price: 102 }];
  const radiusOf = (v) => 100 + (v - 100) * 10;
  const path = averagePath(series, { now: 60_000, since: 0, turnMs: 120_000, turns: 0, radiusOf });
  assert.deepEqual(path.head, point(120, 0));
  assert.deepEqual(path.points.at(-1), path.head);
  assert.ok(path.points.length > 2);
  assert.equal(averagePath([], { now: 1, since: 0, turnMs: 1, turns: 0, radiusOf }), null);
});

test('averageLabels: the strategy own names for the two lines (as on the line chart), else Fast / Slow average', () => {
  assert.deepEqual(averageLabels('EMA 20', 'EMA 100'), { fast: 'EMA 20', slow: 'EMA 100' });
  assert.deepEqual(averageLabels(), { fast: 'Fast average', slow: 'Slow average' });
  assert.deepEqual(averageLabels('SMA 9', ''), { fast: 'SMA 9', slow: 'Slow average' });
});

test('sharedLineLabels: the names every asset shares, else Fast line / Slow line', () => {
  const sma = ['SMA 9', 'SMA 21'];
  assert.deepEqual(sharedLineLabels([{ lines: sma }, { lines: sma }, { lines: null }]), { fast: 'SMA 9', slow: 'SMA 21' }, 'an asset without names does not count');
  assert.deepEqual(sharedLineLabels([{ lines: sma }, { lines: ['EMA 20', 'EMA 100'] }]), MIXED_LINES);
  assert.deepEqual(sharedLineLabels([{ lines: ['SMA 9', 'EMA 100'] }, { lines: sma }]), MIXED_LINES, 'both names must match');
  assert.deepEqual(sharedLineLabels([]), { fast: 'Fast average', slow: 'Slow average' });
  assert.deepEqual(sharedLineLabels([{}]), { fast: 'Fast average', slow: 'Slow average' });
});
