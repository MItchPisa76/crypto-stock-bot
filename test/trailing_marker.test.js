// The trailing stop marker (2.7.0): client/src/trailing.js, shared by the charts, the Orbit and the Portfolio table,
// and the strategy options form's layout (client/src/optionGroups.js: signals in a folding panel, one box each).
import test from 'node:test';
import assert from 'node:assert/strict';
import { trailingOf, trailingText, trailingIndex, trailingToolOn, TRAILING_KEY } from '../client/src/trailing.js';
import { groupOptions, groupIsOff, changedCount } from '../client/src/optionGroups.js';

test('trailingOf: only while the trailing stop is on; the plain trailing stop by default', () => {
  assert.equal(trailingOf(null), null);
  assert.equal(trailingOf({ trailingSince: 0 }), null);
  assert.deepEqual(trailingOf({ trailingSince: 5 }), { since: 5, by: 'Trailing stop' });
  assert.deepEqual(trailingOf({ trailingSince: 5, trailingBy: 'Profit covers the fees' }), { since: 5, by: 'Profit covers the fees' });
});

test('trailingText: names the signal that started it, nothing when off', () => {
  assert.equal(trailingText({}), '');
  const plain = trailingText({ trailingSince: Date.UTC(2026, 11, 14, 10, 5) });
  assert.match(plain, /^Trailing stop on since \S/);
  assert.equal(plain.includes("("), false, "the plain trailing stop is not named twice");
  assert.match(trailingText({ trailingSince: Date.UTC(2026, 11, 14, 10, 5), trailingBy: 'Profit covers the fees' }), /\(Profit covers the fees\)$/);
});

test('trailingIndex: the first chart point at or after the start; -1 before the chart or without a start', () => {
  const times = [10, 20, 30];
  assert.equal(trailingIndex(times, 20), 1);
  assert.equal(trailingIndex(times, 15), 1);
  assert.equal(trailingIndex(times, 99), 2, 'newer than all points: the last');
  assert.equal(trailingIndex(times, 5), -1, 'started before the first point shown');
  assert.equal(trailingIndex([], 5), -1);
  assert.equal(trailingIndex(times, 0), -1);
});

test('the Portfolio table tool is on unless switched off', () => {
  assert.equal(TRAILING_KEY, 'bot-portfolio-trailing');
  assert.equal(trailingToolOn(null), true);
  assert.equal(trailingToolOn('on'), true);
  assert.equal(trailingToolOn('off'), false);
});

test('groupOptions: own rules first, then sections, a box per group in the order they come', () => {
  const opts = [
    { key: 'a' },
    { key: 'drop', section: 'Position signals', group: 'Sharp drop', groupHint: 'A fast fall' },
    { key: 'dropPct', section: 'Position signals', group: 'Sharp drop' },
    { key: 'b' },
    { key: 'trend', section: 'Position signals', group: 'Trend' },
    { key: 'x', section: 'Other' },
  ];
  const { plain, sections } = groupOptions(opts);
  assert.deepEqual(plain.map((o) => o.key), ['a', 'b']);
  assert.deepEqual(sections.map((s) => s.name), ['Position signals', 'Other']);
  assert.deepEqual(sections[0].groups.map((g) => [g.name, g.hint, g.options.map((o) => o.key)]), [['Sharp drop', 'A fast fall', ['drop', 'dropPct']], ['Trend', '', ['trend']]]);
  assert.equal(sections[1].groups[0].name, 'Other', 'no group: the section name');
});

test('a box is off when its first option is off; changedCount counts values that differ', () => {
  const g = { options: [{ key: 'drop' }, { key: 'dropPct' }] };
  assert.equal(groupIsOff(g, { drop: 'off' }), true);
  assert.equal(groupIsOff(g, { drop: 'sell' }), false);
  assert.equal(changedCount(g.options, { drop: 'sell', dropPct: 3 }, { drop: 'off', dropPct: 3 }), 1);
});
