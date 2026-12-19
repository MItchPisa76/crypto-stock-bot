// The stop-display plugin's own dashboard parts: recap line and Settings form in its ui/ (moved from the core).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recap } from '../ui/recap.js';

test('recap: stop display, where the current stop is shown', () => {
  assert.equal(recap({ status: { stopDisplay: { chart: true, table: false, telegram: true } } }), 'Current stop shown on: chart, Telegram /info');
  assert.equal(recap({ status: { stopDisplay: { chart: false, table: false, telegram: false } } }), 'Shown nowhere (all three switched off)');
  assert.equal(recap({ status: {} }), null, 'plugin off');
});

test('its ui/index.jsx brings the Settings form and the recap', () => {
  const ui = fs.readFileSync(new URL('../ui/index.jsx', import.meta.url), 'utf8');
  assert.match(ui, /export default \{ settings: StopDisplay, recap \}/);
});
