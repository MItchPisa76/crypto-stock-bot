// A short on the Orbit tab is drawn as the mirror image of a long around its entry price.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mirrorPrice, geo, radiusFor, raisedStopRadius, zoneOf, RINGS } from '../ui/orbit.js';

const long = { entry: 100, stop: 95, takeProfit: 110 };
const short = { short: true, entry: 100, stop: 105, takeProfit: 90 };

test('mirrorPrice flips a short around its entry; a long and missing prices stay as they are', () => {
  assert.equal(mirrorPrice(short, 90), 110);
  assert.equal(mirrorPrice(short, 105), 95);
  assert.equal(mirrorPrice(long, 90), 90);
  assert.equal(mirrorPrice(short, null), null);
});

test('geo: a short becomes the long it mirrors (stop below, take-profit above, highest/lowest swapped)', () => {
  const g = geo({ ...short, highest: 103, lowest: 96 });
  assert.equal(g.stop, 95);
  assert.equal(g.takeProfit, 110);
  assert.equal(g.highest, 104);
  assert.equal(g.lowest, 97);
  assert.equal(geo(long), long);
});

test('a short sits on the same rings as the mirrored long', () => {
  for (const [s, l] of [[100, 100], [95, 105], [90, 110], [105, 95], [97, 103]]) {
    assert.equal(radiusFor(short, s), radiusFor(long, l), `short at ${s}`);
  }
  assert.equal(radiusFor(short, 90), RINGS.target);
  assert.equal(radiusFor(short, 105), RINGS.stop);
  assert.equal(zoneOf(short, 90), 'past the take-profit');
  assert.equal(zoneOf(short, 105), 'at the stop-loss');
});

test('a short whose stop moved below its entry shows the raised-stop mark', () => {
  assert.equal(raisedStopRadius({ ...short, trailingStopPct: 0.02, lowest: 95 }), radiusFor(short, 95 * 1.02));
  assert.equal(raisedStopRadius(short), null);
});
