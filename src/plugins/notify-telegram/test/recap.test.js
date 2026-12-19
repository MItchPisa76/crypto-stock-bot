// The notify-telegram plugin's own dashboard parts: recap line and Settings form in its ui/ (moved from the core).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recap } from '../ui/recap.js';

const pluginRecap = (name, data) => recap(data);

test('recap: Telegram, from no token to on with profit alerts', () => {
  const t = (telegram) => pluginRecap('notify-telegram', { status: { telegram } });
  assert.equal(t({ hasToken: false }), 'Not set up yet (no bot token)');
  assert.equal(t({ hasToken: true, configured: false }), 'Not connected to a chat yet');
  assert.equal(t({ hasToken: true, configured: true, on: false }), 'Off');
  const on = { hasToken: true, configured: true, on: true, events: ['trade'] };
  assert.equal(t({ ...on, moves: { on: false } }), 'On: buys and sells; profit alerts off');
  assert.equal(t({ ...on, moves: { on: true, mode: 'gainLoss', lossPct: 0.01, gainPct: 0.02 } }), 'On: buys and sells; profit alerts: losing or winning (−1% / +2%)');
  assert.equal(t({ ...on, moves: { on: true, mode: 'recover', lossPct: 0.005, gainPct: 0.02 } }), 'On: buys and sells; profit alerts: losing, then back (−0.5%)');
});

test('its ui/index.jsx brings the Settings form and the recap', () => {
  const ui = fs.readFileSync(new URL('../ui/index.jsx', import.meta.url), 'utf8');
  assert.match(ui, /export default \{ settings: TelegramAlerts, recap \}/);
});
