// chart-line: which tools are on (kept in the browser), all on by default = the chart as it always was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, normalizePrefs, toolsRecap } from '../ui/prefs.js';

test('defaults: strategy lines, RSI and buys/sells all on', () => {
  assert.deepEqual(normalizePrefs(null), { lines: true, rsi: true, markers: true });
  assert.deepEqual(TOOLS.map(t => t.id), ['lines', 'rsi', 'markers']);
});

test('saved true/false kept, junk ignored; the recap says what is drawn', () => {
  assert.deepEqual(normalizePrefs('{"rsi":false,"lines":"no"}'), { lines: true, rsi: false, markers: true });
  assert.deepEqual(normalizePrefs('{'), normalizePrefs(null));
  assert.equal(toolsRecap({ lines: true, rsi: false, markers: true }), 'Price with Strategy lines, Buys and sells (this browser)');
  assert.equal(toolsRecap({ lines: false, rsi: false, markers: false }), 'Price only (this browser)');
});
