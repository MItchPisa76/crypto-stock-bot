// The market-close plugin's own dashboard parts: recap line and Settings form in its ui/ (moved from the core).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recap } from '../ui/recap.js';

test('recap: market close, from the settings', () => {
  assert.equal(recap({ settings: { marketClose: { on: true, minutes: 15 } } }), 'Sells 15 minutes before the market closes');
  assert.equal(recap({ settings: { marketClose: { on: false, minutes: 15 } } }), 'Off: positions are kept over the close');
  assert.equal(recap({ settings: null }), null, 'settings not loaded yet');
});

test('its ui/index.jsx brings the Settings form and the recap', () => {
  const ui = fs.readFileSync(new URL('../ui/index.jsx', import.meta.url), 'utf8');
  assert.match(ui, /export default \{ settings: MarketClose, recap \}/);
});
