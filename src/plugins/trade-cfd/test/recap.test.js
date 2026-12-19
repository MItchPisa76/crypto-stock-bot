// The trade-cfd plugin's own dashboard parts: recap line and Settings form in its ui/ (moved from the core).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recap } from '../ui/recap.js';

test('trade-cfd recap: the default direction, how many assets have their own, real money stays long', () => {
  assert.equal(recap({ settings: {} }), null, 'plugin off');
  assert.equal(recap({ settings: { cfd: { direction: 'long', assets: {} } } }), 'Paper: long only; real money stays long');
  assert.equal(recap({ settings: { cfd: { direction: 'both', assets: { 'binance:BTC/USDT': 'short' } } } }), 'Paper: long and short, 1 asset with their own choice; real money stays long');
});

test('its ui/index.jsx brings the Settings form (assets from the status) and the recap', () => {
  const ui = fs.readFileSync(new URL('../ui/index.jsx', import.meta.url), 'utf8');
  assert.match(ui, /<TradeCfd symbols=\{status\.symbols\} busy=\{busy\} onToast=\{onToast\} \/>/);
  assert.match(ui, /export default \{ settings: Settings, recap \}/);
});
