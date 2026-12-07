import test from 'node:test';
import assert from 'node:assert/strict';
import { RINGS, radiusFor, zoneOf, bounds, point } from '../client/src/orbit.js';

const pos = { entry: 100, stop: 98, takeProfit: 104 };

test('orbit: every position uses the same rings (stop, buy, take-profit)', () => {
  assert.equal(radiusFor(pos, 100), RINGS.buy);
  assert.equal(radiusFor(pos, 98), RINGS.stop);
  assert.equal(radiusFor(pos, 104), RINGS.target);
  assert.equal(radiusFor(pos, 102), (RINGS.buy + RINGS.target) / 2, 'halfway to the take-profit');
  assert.equal(radiusFor(pos, 99), (RINGS.buy + RINGS.stop) / 2);
  // a very different trade, same relative place, same radius
  assert.equal(radiusFor({ entry: 50000, stop: 45000, takeProfit: 70000 }, 60000), radiusFor(pos, 102));
  assert.equal(radiusFor(pos, 200), RINGS.max, 'past the take-profit: clamped outside the outer ring');
  assert.equal(radiusFor(pos, 1), RINGS.min);
  assert.equal(radiusFor(pos, null), RINGS.buy);
});

test('orbit: missing stop or take-profit is mirrored around the buy price', () => {
  assert.deepEqual(bounds({ entry: 100, stop: 95, takeProfit: null }), { stop: 95, target: 105, hasStop: true, hasTarget: false });
  assert.deepEqual(bounds({ entry: 100, stop: null, takeProfit: 110 }), { stop: 90, target: 110, hasStop: false, hasTarget: true });
  assert.deepEqual(bounds({ entry: 100 }), { stop: 98, target: 102, hasStop: false, hasTarget: false });
});

test('orbit: words and points', () => {
  assert.equal(zoneOf(pos, 103), '75% of the way to the take-profit');
  assert.equal(zoneOf(pos, 99), '50% of the way to the stop-loss');
  assert.equal(zoneOf(pos, 105), 'past the take-profit');
  assert.equal(zoneOf(pos, 97), 'at the stop-loss');
  const top = point(100, 0);
  assert.ok(Math.abs(top.x - 300) < 1e-9 && Math.abs(top.y - 200) < 1e-9);
  const right = point(100, 0.25);
  assert.ok(Math.abs(right.x - 400) < 1e-9 && Math.abs(right.y - 300) < 1e-9);
});

test('orbit lightning: direction since the last refresh, fade, Telegram-like colors', async () => {
  const { trendOf, flashLevel, BOLT_COLORS, FLASH_MS } = await import('../client/src/orbit.js');
  assert.equal(trendOf(100, 101), 'up');
  assert.equal(trendOf(100, 99), 'down');
  assert.equal(trendOf(100, 100, 'down'), 'down', 'no change keeps the last direction');
  assert.equal(trendOf(undefined, 100), null, 'first refresh: nothing to compare');
  assert.equal(trendOf(100, null, 'up'), 'up');
  assert.equal(flashLevel(0), 1);
  assert.equal(flashLevel(FLASH_MS / 2), 0.5);
  assert.equal(flashLevel(FLASH_MS), 0);
  assert.equal(flashLevel(5000, true), 0.85, 'paused / reduced motion: steady');
  assert.deepEqual(Object.keys(BOLT_COLORS), ['up', 'down']);
});

test('orbit lightning settings: defaults, saved values, broken or out-of-range values', async () => {
  const { normalizeLightning, LIGHTNING_DEFAULTS, flashLevel } = await import('../client/src/orbit.js');
  assert.deepEqual(normalizeLightning(''), LIGHTNING_DEFAULTS);
  assert.deepEqual(normalizeLightning('{oops'), LIGHTNING_DEFAULTS);
  assert.deepEqual(normalizeLightning(null), LIGHTNING_DEFAULTS);
  const mine = normalizeLightning(JSON.stringify({ on: false, style: 'ring', up: '#00FF00', down: '#ff00aa', size: 1.5, duration: 1500, which: 'open' }));
  assert.deepEqual(mine, { on: false, style: 'ring', up: '#00ff00', down: '#ff00aa', size: 1.5, duration: 1500, which: 'open' });
  const bad = normalizeLightning({ on: 'yes', style: 'star', up: 'red', down: '#12', size: 9, duration: 50, which: 'some' });
  assert.deepEqual(bad, { ...LIGHTNING_DEFAULTS, size: 2, duration: 200 });
  assert.equal(flashLevel(750, false, 1500), 0.5, 'the fade follows the chosen duration');
});

test('orbit trail: length setting, points kept for the chosen time, jumps restart it, fading pieces', async () => {
  const { normalizeTrail, trailMs, addTrailPoint, trailPieces, TRAIL_DEFAULTS } = await import('../client/src/orbit.js');
  assert.deepEqual(normalizeTrail(''), TRAIL_DEFAULTS);
  assert.deepEqual(normalizeTrail('{"length":180}'), { length: 180 });
  assert.deepEqual(normalizeTrail({ length: 999 }), { length: 360 });
  assert.deepEqual(normalizeTrail({ length: -5 }), { length: 0 });
  assert.deepEqual(normalizeTrail('{bad'), TRAIL_DEFAULTS);
  assert.equal(trailMs(90, 90_000), 22_500, 'a quarter turn of a 90 s orbit');

  const list = [];
  for (let t = 0; t <= 1000; t += 20) addTrailPoint(list, { t, x: t / 100, y: 0 }, 500);
  assert.ok(list.length >= 6 && list.length <= 8, `about 500 ms of points every 80 ms (${list.length})`);
  assert.ok(list[0].t >= 500);
  addTrailPoint(list, { t: 1100, x: 200, y: 200 }, 500);
  assert.equal(list.length, 1, 'a jump starts again');

  assert.deepEqual(trailPieces([{ t: 0, x: 0, y: 0 }]), []);
  const pts = Array.from({ length: 25 }, (_, i) => ({ t: i, x: i, y: 0 }));
  const pieces = trailPieces(pts, 12);
  assert.ok(pieces.length <= 12 && pieces.length > 1);
  assert.ok(pieces[0].opacity < pieces.at(-1).opacity, 'fades towards the oldest end');
  assert.equal(pieces.at(-1).opacity, 0.6);
  assert.match(pieces[0].d, /^M0\.0,0\.0L1\.0,0\.0/);
});

test('orbit card: ETA to the take-profit or stop-loss at the current pace, durations in words', async () => {
  const { etaTo, durationText, RINGS } = await import('../client/src/orbit.js');
  const p = { entry: 100, stop: 95, takeProfit: 110 };
  assert.deepEqual(etaTo(p, 105, 0.5), { target: 'take-profit', minutes: 10 });
  assert.deepEqual(etaTo(p, 100, -1), { target: 'stop-loss', minutes: 5 });
  assert.equal(etaTo(p, 105, 0), null);
  assert.equal(etaTo(p, 105, NaN), null);
  assert.equal(etaTo({ ...p, takeProfit: null }, 105, 1), null, 'rising without a take-profit');
  assert.equal(etaTo({ ...p, runHigh: 112 }, 111, 1), null, 'already past the take-profit');
  assert.equal(etaTo(p, 105, 0.0000001), null, 'more than a week away');
  assert.equal(durationText(0.5), 'under a minute');
  assert.equal(durationText(25.4), 'about 25 min');
  assert.equal(durationText(190), 'about 3 h 10 min');
  assert.equal(durationText(120), 'about 2 h');
  assert.equal(durationText(3 * 1440), 'about 3 days');
  assert.ok(RINGS.stop < 100 && RINGS.min < RINGS.stop && RINGS.core < RINGS.min, 'smaller stop-loss ring');
});
