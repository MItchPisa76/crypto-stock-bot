// Orbit (2.7.0): zoom below 1× (whole frame smaller, round orbits), one step per refresh with a short glide,
// the step a past price belongs to (tails that hold still), and the Trailing stop ring choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FULL, OUT_LEVELS, MIN_ZOOM, zoomInStep, zoomOutStep, zoomOf, shownBox, stretchOf, zoomAt, clampView, FRAME } from '../ui/zoom.js';
import { glideTurns, stepIndexAt, stepDue, normalizeTrailMark, REFRESH_STEPS, STEP_GLIDE_MS, QUIET_STEPS_AFTER } from '../ui/orbit.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('− from 1× goes down 0.75, 0.5, 0.3 and stops there; + comes back up, then zooms in', () => {
  assert.deepEqual(OUT_LEVELS, [0.75, 0.5, 0.3]);
  assert.equal(MIN_ZOOM, 0.3);
  let v = FULL;
  const down = []
  for (let i = 0; i < 4; i++) { v = zoomOutStep(v); down.push(zoomOf(v)); }
  assert.deepEqual(down, [0.75, 0.5, 0.3, 0.3]);
  const up = []
  for (let i = 0; i < 4; i++) { v = zoomInStep(v); up.push(Math.round(zoomOf(v) * 100) / 100); }
  assert.deepEqual(up, [0.5, 0.75, 1, 1.5]);
  assert.ok(near(zoomOf(zoomOutStep(v)), 1), 'zoomed in, − goes back towards 1×');
});

test('below 1× the whole frame is drawn smaller in the middle and the orbits stay round', () => {
  const half = { ...FULL, out: 0.5 };
  const b = shownBox(half);
  assert.ok(near(b.width, FRAME.width * 2) && near(b.height, FRAME.height * 2));
  assert.ok(near(b.x + b.width / 2, 300) && near(b.y + b.height / 2, 300), 'centred on the orbit');
  assert.equal(stretchOf(half), 1);
  assert.equal(stretchOf(FULL), 1);
  assert.deepEqual(clampView({ ...zoomAt(FULL, 2), out: 0.5 }).out, undefined, 'out only on the whole frame');
  assert.ok(near(zoomOf(zoomAt(half, 2)), 2), 'the wheel from below 1× zooms from 1×');
});

test('glideTurns: one step from n - 1 to n over the glide time, then held', () => {
  assert.ok(near(glideTurns(1, 0), 0));
  assert.ok(near(glideTurns(1, STEP_GLIDE_MS), 1 / REFRESH_STEPS));
  assert.ok(near(glideTurns(1, STEP_GLIDE_MS * 5), 1 / REFRESH_STEPS), 'held after the glide');
  const mid = glideTurns(3, STEP_GLIDE_MS / 2);
  assert.ok(mid > 2 / REFRESH_STEPS && mid < 3 / REFRESH_STEPS);
  assert.ok(near(glideTurns(2, 0, { glideMs: 0 }), 2 / REFRESH_STEPS), 'no glide: at once');
});

test('stepIndexAt: a price keeps the step it came at; earlier prices one step per candle back', () => {
  const steps = { start: 1000, base: 5, times: [1000, 2000, 4000] };
  assert.equal(stepIndexAt(1000, steps), 5);
  assert.equal(stepIndexAt(1500, steps), 5.5, 'between two steps: in proportion');
  assert.equal(stepIndexAt(5000, steps), 7, 'after the last step: at it');
  assert.equal(stepIndexAt(900, steps, [700, 800, 900]), -1, 'before the view opened: counted back by candles');
  assert.equal(stepIndexAt(700, steps, [700, 800, 900]), -3);
  assert.equal(stepIndexAt(1500, { start: 1000, times: [] }), null, 'no step yet');
});

test('the Trailing stop ring is on unless switched off', () => {
  assert.equal(normalizeTrailMark(undefined), true);
  assert.equal(normalizeTrailMark(''), true);
  assert.equal(normalizeTrailMark('false'), false);
  assert.equal(normalizeTrailMark(false), false);
  assert.equal(normalizeTrailMark('nonsense'), true);
});

test('stepDue: new prices step once per refresh; a closed market (no new prices) still steps after a while', () => {
  assert.equal(stepDue(true, 5000, 5000), true, 'new prices after a refresh');
  assert.equal(stepDue(true, 1000, 5000), false, 'at most one step per refresh');
  assert.equal(stepDue(false, 5000, 5000), false, 'no new prices: waits a little longer for them');
  assert.equal(stepDue(false, 5000 * QUIET_STEPS_AFTER, 5000), true, 'still nothing new: steps anyway, so a closed asset keeps turning');
  assert.equal(stepDue(false, 1e9, null), false, 'no refresh known: only new prices step');
});
