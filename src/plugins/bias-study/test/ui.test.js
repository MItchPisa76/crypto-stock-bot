// The Bias view's pure helpers: the saved choice, the value range, axis labels, windows (wrapping), slot words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeChoice, valueRange, axisLabels, inWindow, slotText, verdictTone, windowText, pctText } from '../ui/shape.js';

test('the saved choice: unknown values fall back to hours and two halves', () => {
  assert.deepEqual(normalizeChoice(null), { kind: 'hour', parts: 2 });
  assert.deepEqual(normalizeChoice('not json'), { kind: 'hour', parts: 2 });
  assert.deepEqual(normalizeChoice('{"kind":"week","parts":"3"}'), { kind: 'week', parts: 3 });
  assert.deepEqual(normalizeChoice({ kind: 'year', parts: 9 }), { kind: 'hour', parts: 2 });
});

test('the value range holds 0 and the values, a flat list still has a span', () => {
  const r = valueRange([0.2, 0.5, null]);
  assert.ok(r.lo < 0 && r.hi > 0.5);
  const f = valueRange([0, 0]);
  assert.ok(f.hi - f.lo > 0);
});

test('axis labels per kind, fewer on a phone', () => {
  const hours = Array.from({ length: 24 }, (_, i) => i);
  assert.equal(axisLabels('hour', hours).length, 8);
  assert.equal(axisLabels('hour', hours, true).length, 4);
  assert.deepEqual(axisLabels('week', Array.from({ length: 168 }, (_, i) => i)).map((l) => l.text), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.equal(axisLabels('month', Array.from({ length: 12 }, (_, i) => i + 1))[0].text, 'Jan');
  assert.equal(axisLabels('monthDay', Array.from({ length: 23 }, (_, i) => i + 1))[0].text, '1');
});

test('a window: start in, end out, and it may wrap past midnight', () => {
  assert.ok(inWindow(10, { start: 10, end: 15 }));
  assert.ok(!inWindow(15, { start: 10, end: 15 }));
  assert.ok(inWindow(23, { start: 22, end: 2 }) && inWindow(1, { start: 22, end: 2 }));
  assert.ok(!inWindow(2, { start: 22, end: 2 }));
  assert.ok(!inWindow(3, null));
});

test('a slot in plain words, verdict tones and window words', () => {
  const study = {
    slots: [{ label: '10:00', mean: 0.012, n: 120, unstable: true, why: 'sign' }],
    parts: [{ slots: [{ mean: 0.02 }] }, { slots: [{ mean: -0.004 }] }],
  };
  assert.equal(slotText(study, 0), '10:00: +0.012 % on average (120 times); part 1 +0.020 %, part 2 -0.004 %; unstable: the sign changes between sub-periods.');
  assert.equal(verdictTone('helps'), 'gain');
  assert.equal(verdictTone('hurts'), 'loss');
  assert.equal(verdictTone('no clear effect'), 'neutral');
  assert.equal(windowText({ side: 'short', label: '10:00 to 12:00' }), 'Short 10:00 to 12:00');
  assert.equal(windowText(null), null);
  assert.equal(pctText(null), '—');
});
