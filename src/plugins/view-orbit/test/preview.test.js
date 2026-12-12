// The orbit preview in the Open a position form: real distances from the price, one scale for both sides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { previewLevels, previewRadii, PREVIEW } from '../ui/preview.js';

const byKey = (list) => Object.fromEntries(list.map(l => [l.key, l]));
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

test('long: take-profit above, stop-loss below, fees covered just above the price', () => {
  const l = byKey(previewLevels({ price: 100, stopPct: 0.05, takeProfitPct: 0.1, feePct: 0.001 }));
  near(l.target.price, 110, 'take-profit');
  near(l.stop.price, 95, 'stop');
  near(l.fees.price, 100 * 1.001 / 0.999, 'fees covered');
  assert.equal(l.target.side, 'gain');
  assert.equal(l.stop.side, 'loss');
  assert.equal(l.stop.active, true);
});

test('short: the same distances on the other side of the price', () => {
  const l = byKey(previewLevels({ price: 100, short: true, stopPct: 0.05, takeProfitPct: 0.1, feePct: 0.001 }));
  near(l.target.price, 90, 'take-profit');
  near(l.stop.price, 105, 'stop');
  near(l.fees.price, 100 * 0.999 / 1.001, 'fees covered');
  assert.equal(l.target.side, 'gain');
  assert.equal(l.stop.side, 'loss');
});

test('the closer of the stop-loss and the trailing stop is the one the bot sells at first', () => {
  const l = byKey(previewLevels({ price: 100, stopPct: 0.05, trailPct: 0.01 }));
  assert.equal(l.trail.active, true);
  assert.equal(l.stop.active, undefined);
});

test('no price = nothing to draw; zero settings = no ring', () => {
  assert.deepEqual(previewLevels({ price: 0, stopPct: 0.05 }), []);
  assert.deepEqual(previewLevels({ price: 100 }), []);
});

test('radii: the farthest level of each side just fits; a wider stop is a smaller inner ring', () => {
  const r = byKey(previewRadii(previewLevels({ price: 100, stopPct: 0.05, takeProfitPct: 0.02 })));
  // one scale for both sides: the stop (5%) is the limit, so it sits on the smallest ring
  near(r.stop.r, PREVIEW.min, 'stop');
  assert.ok(r.target.r > PREVIEW.buy && r.target.r < PREVIEW.max);
  const wider = byKey(previewRadii(previewLevels({ price: 100, stopPct: 0.02, takeProfitPct: 0.02 })));
  assert.ok(wider.target.r > r.target.r, 'a closer stop leaves more room for the take-profit');
});

test('radii: a far liquidation does not squeeze the rings; it is drawn at the edge, marked far', () => {
  const levels = previewLevels({ price: 100, short: true, stopPct: 0.05, takeProfitPct: 0.02, liquidationPrice: 199 });
  const r = byKey(previewRadii(levels));
  near(r.stop.r, PREVIEW.min, 'stop still on the smallest ring');
  assert.equal(r.liq.far, true);
  assert.equal(r.liq.r, PREVIEW.min - 8);
  near(r.liq.price, 199, 'its price stays as it is');
});
