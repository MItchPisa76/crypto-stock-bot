// chart-line: the server side only says the line chart exists (the chart itself is dashboard code in ui/).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import register from '../index.js';

test('registers one chart tool, the line chart, first in the picker', () => {
  const calls = [];
  register({ chart: (c) => calls.push(c) });
  assert.deepEqual(calls, [{ id: 'line', label: 'Line chart', order: 1 }]);
});

test('ships the dashboard part the dashboard looks for (charts.line with a Component and a Legend)', () => {
  const src = fs.readFileSync(new URL('../ui/index.jsx', import.meta.url), 'utf8');
  assert.match(src, /charts:\s*\{\s*line:/);
  assert.match(src, /Legend/);
});
