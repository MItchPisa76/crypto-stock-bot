// The trade chart's geometry: candle times in order, the range holds both prices, the held part ends at them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { heldPart, rangeOf, timeLabels, timesOf } from '../ui/scale.js';

const row = { openedAt: 500, closedAt: 90, entry: 10, exit: 12, trade: { entryTime: 500, exitTime: 400 } };

test('trade chart: open and close on the candle clock, in order', () => {
  const t = timesOf(row);
  assert.equal(t.openedAt, 400);
  assert.equal(t.closedAt, 500);
  assert.deepEqual([timesOf({ openedAt: 1, closedAt: 9 }).openedAt, timesOf({ openedAt: 1, closedAt: 9 }).closedAt], [1, 9]);
});

test('trade chart: the range holds the points and both prices, with room', () => {
  const r = rangeOf([{ t: 300, price: 11 }, { t: 600, price: 11.5 }], { openedAt: 400, closedAt: 500, entry: 10, exit: 12 });
  assert.equal(r.from, 300);
  assert.equal(r.to, 600);
  assert.ok(r.lo < 10 && r.hi > 12);
  assert.ok(rangeOf([], { openedAt: 5, closedAt: 5, entry: 1, exit: 1 }).to > 5); // never a zero span
});

test('trade chart: the held part runs from the buy price to the sell price', () => {
  const pts = [{ t: 300, price: 9 }, { t: 450, price: 11 }, { t: 600, price: 13 }];
  assert.deepEqual(heldPart(pts, { openedAt: 400, closedAt: 500, entry: 10, exit: 12 }).map((p) => p.price), [10, 11, 12]);
  assert.equal(timeLabels(0, 1000, 4).length, 4);
});
