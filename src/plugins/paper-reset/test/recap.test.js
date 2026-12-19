// The paper-reset plugin's own dashboard parts: recap line and dialog in its ui/ (moved from the core).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recap } from '../ui/recap.js';

test('recap: paper reset, statistics counted from the start or since a reset', () => {
  assert.equal(recap({ status: { paperReset: {} } }), 'Statistics counted from the start');
  assert.match(recap({ status: { paperReset: { statsSince: Date.UTC(2026, 0, 2) } } }), /^Statistics counted since /);
  assert.equal(recap({ status: {} }), null, 'plugin off');
});

test('its ui/index.jsx brings the dialog and the recap', () => {
  const ui = fs.readFileSync(new URL('../ui/index.jsx', import.meta.url), 'utf8');
  assert.match(ui, /export default \{ settings: PaperReset, recap \}/);
});
