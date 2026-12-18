// The display plugin's choices (ui/prefs.js) and how they reach core format.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, formatOf, normalizePrefs, recapText } from '../ui/prefs.js';
import { clock, dateTime, money, pct, price, setDisplayFormat } from '../../../../client/src/format.js';

test('normalizePrefs: defaults for nothing, broken text or unknown values', () => {
  assert.deepEqual(normalizePrefs(''), DEFAULT_PREFS);
  assert.deepEqual(normalizePrefs('{oops'), DEFAULT_PREFS);
  assert.deepEqual(normalizePrefs('null'), DEFAULT_PREFS);
  assert.deepEqual(normalizePrefs(JSON.stringify({ textSize: 300, compact: 'yes', numbers: 'roman', clock: '25' })), DEFAULT_PREFS);
  assert.deepEqual(normalizePrefs(JSON.stringify({ textSize: '110', compact: true, numbers: 'comma', clock: '24' })), { textSize: 110, compact: true, numbers: 'comma', clock: '24' });
});

test('formatOf: the default leaves the browser its own way', () => {
  assert.deepEqual(formatOf('{}'), { locale: undefined, hour12: undefined });
  assert.deepEqual(formatOf({ numbers: 'comma', clock: '24' }), { locale: 'de-DE', hour12: false });
  assert.deepEqual(formatOf({ numbers: 'dot', clock: '12' }), { locale: 'en-US', hour12: true });
});

test('recapText: what is changed, or that nothing is', () => {
  assert.equal(recapText('{}'), 'As the dashboard comes');
  assert.equal(recapText({ textSize: 110, compact: true, numbers: 'comma', clock: '24' }), 'Text 110%, compact rows, 1.234,56, 24 hours');
  assert.equal(recapText({ compact: true }), 'Compact rows');
});

test('format.js: setDisplayFormat changes how numbers and times are written; nothing set = as before', () => {
  const before = money(1234.5);
  const t = Date.UTC(2026, 0, 2, 14, 5);
  setDisplayFormat(formatOf({ numbers: 'comma', clock: '24' }));
  assert.equal(money(1234.5), '1.234,50');
  assert.equal(price(91234.567), '91.234,57');
  assert.equal(pct(-1.5), '-1,50%');
  assert.match(clock(t), /^\d{2}:\d{2}$/, 'a 24-hour time without AM / PM');
  setDisplayFormat({});
  const dateBefore = dateTime(t);
  setDisplayFormat(formatOf({ numbers: 'comma' }));
  assert.equal(dateTime(t), dateBefore, 'dates keep the browser\'s language: only the numbers change');
  setDisplayFormat(formatOf({ numbers: 'dot', clock: '12' }));
  assert.equal(money(1234.5), '1,234.50');
  assert.match(clock(t), /AM|PM/);
  setDisplayFormat({});
  assert.equal(money(1234.5), before, 'back to the browser\'s way');
  assert.equal(pct(-1.5), '-1.50%', 'as before: toFixed');
});
