// The orbit preview in the Open a position form: real distances from the price, one scale for both sides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { previewLevels, previewRadii, previewTail, livePlace, PREVIEW, PREVIEW_TURN_MS } from '../ui/preview.js';
import { tailScale } from '../ui/orbit.js';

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

test('radii: stop-loss, fees covered and take-profit on their fixed rings, whatever their distances', async () => {
  const { PREVIEW_RINGS } = await import('../ui/preview.js');
  for (const form of [{ stopPct: 0.05, takeProfitPct: 0.02, feePct: 0.001 }, { stopPct: 0.01, takeProfitPct: 0.2, feePct: 0.003 }]) {
    const r = byKey(previewRadii(previewLevels({ price: 100, ...form })));
    near(r.stop.r, PREVIEW_RINGS.stop, 'stop');
    near(r.fees.r, PREVIEW_RINGS.fees, 'fees');
    near(r.target.r, PREVIEW_RINGS.target, 'take-profit');
  }
  assert.ok(PREVIEW.min < PREVIEW_RINGS.stop && PREVIEW_RINGS.stop < PREVIEW.buy && PREVIEW.buy < PREVIEW_RINGS.fees && PREVIEW_RINGS.fees < PREVIEW_RINGS.target && PREVIEW_RINGS.target < PREVIEW.max);
});

test('radii: a far liquidation is kept at the inner edge (it is listed, not drawn as a ring)', () => {
  const levels = previewLevels({ price: 100, short: true, stopPct: 0.05, takeProfitPct: 0.02, liquidationPrice: 199 });
  const r = byKey(previewRadii(levels));
  assert.equal(r.liq.r, PREVIEW.min - 8);
  near(r.liq.price, 199, 'its price stays as it is');
});

test('live price: in proportion between the rings around it, out as the trade would gain, in as it would lose', async () => {
  const { livePlace, PREVIEW_RINGS: R } = await import('../ui/preview.js');
  const levels = previewLevels({ price: 100, stopPct: 0.05, takeProfitPct: 0.1, feePct: 0.001 });
  const fees = byKey(levels).fees.pct;
  assert.equal(livePlace({ price: 100, livePrice: 100 }, levels).r, PREVIEW.buy);
  near(livePlace({ price: 100, livePrice: 97.5 }, levels).r, (R.stop + R.buy) / 2, 'halfway to the stop');
  near(livePlace({ price: 100, livePrice: 100 * (1 + fees / 2) }, levels).r, (R.buy + R.fees) / 2, 'halfway to fees covered');
  near(livePlace({ price: 100, livePrice: 110 }, levels).r, R.target, 'on the take-profit ring');
  const up = livePlace({ price: 100, livePrice: 101 }, levels);
  assert.equal(up.gain, true);
  assert.ok(up.r > R.fees && up.r < R.target);
  const short = livePlace({ price: 100, livePrice: 101, short: true }, levels);
  near(short.r, R.buy - 0.2 * (R.buy - R.stop), 'short, price up 1% = a fifth of the way to its 5% stop');
  assert.equal(short.gain, false);
});

test('live price: kept just inside and outside the drawing; nothing without both prices; moves with no rings too', async () => {
  const { livePlace } = await import('../ui/preview.js');
  const levels = previewLevels({ price: 100, stopPct: 0.05, takeProfitPct: 0.1 });
  assert.equal(livePlace({ price: 100, livePrice: 150 }, levels).r, PREVIEW.max + 6);
  assert.equal(livePlace({ price: 100, livePrice: 50 }, levels).r, PREVIEW.min - 8);
  assert.equal(livePlace({ price: 100, livePrice: null }, levels), null);
  assert.ok(livePlace({ price: 100, livePrice: 101 }, []).r > PREVIEW.buy);
});

test('tail of the live price since the form opened: behind the planet, out for a gain, in for a loss', () => {
  const draft = { price: 100, short: false, stopPct: 0.05, takeProfitPct: 0.1, feePct: 0.001 };
  const levels = previewLevels(draft);
  const samples = [{ t: 0, price: 99 }, { t: PREVIEW_TURN_MS / 4, price: 101 }, { t: PREVIEW_TURN_MS / 2, price: 100 }];
  const tail = previewTail(samples, { now: PREVIEW_TURN_MS / 2, since: 0, draft, levels, tailScale });
  near(tail[0].x, -livePlace({ price: 100, livePrice: 99 }, levels).r, 'half a turn ago = opposite side');
  const top = -livePlace({ price: 100, livePrice: 101 }, levels).r;
  assert.ok(tail.some((p) => Math.abs(p.y - top) < 1e-9 && Math.abs(p.x) < 1e-9), 'a quarter turn ago = above (counter-clockwise behind)');
  near(tail.at(-1).x, PREVIEW.buy, 'now = the planet, on the middle ring at the form price');
  assert.equal(tail.length, 1 + 30 + 30, 'the gaps filled in 3-degree steps');
  assert.ok(livePlace({ price: 100, livePrice: 101 }, levels).r > PREVIEW.buy);
  assert.deepEqual(previewTail(samples, { now: 0, since: 0, draft, levels, tailScale }), [], 'nothing before the form opened');
});

test('the preview draws four rings: stop-loss, the start price (middle), fees covered and take-profit', async () => {
  const { previewLevels, ringLevels, previewRadii, PREVIEW, RING_KEYS } = await import('../ui/preview.js');
  assert.deepEqual(RING_KEYS, ['stop', 'fees', 'target']);
  const all = previewLevels({ price: 100, stopPct: 0.05, takeProfitPct: 0.1, trailPct: 0.02, feePct: 0.001, liquidationPrice: 60 });
  assert.deepEqual(all.map((l) => l.key).sort(), ['fees', 'liq', 'stop', 'target', 'trail'], 'the list keeps every level');
  const rings = previewRadii(ringLevels(all));
  assert.deepEqual(rings.map((l) => l.key), ['target', 'fees', 'stop']);
  const r = Object.fromEntries(rings.map((l) => [l.key, l.r]));
  assert.ok(r.stop < PREVIEW.buy && PREVIEW.buy < r.fees && r.fees < r.target, 'stop inside, fees and take-profit outside');
});
