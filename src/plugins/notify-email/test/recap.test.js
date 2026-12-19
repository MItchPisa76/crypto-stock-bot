// The notify-email plugin's own dashboard parts: recap line and Settings form in its ui/ (moved from the core).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recap } from '../ui/recap.js';

const pluginRecap = (name, data) => recap(data);

test('recap: email alerts, not set up / off / on with the chosen alerts', () => {
  assert.equal(pluginRecap('notify-email', { status: {} }), null, 'plugin off: no email status');
  assert.equal(pluginRecap('notify-email', { status: { email: { configured: false } } }), 'Not set up yet (SMTP settings in .env)');
  assert.equal(pluginRecap('notify-email', { status: { email: { configured: true, on: false } } }), 'Off');
  assert.equal(pluginRecap('notify-email', { status: { email: { configured: true, on: true, to: 'me@x', events: ['trade', 'approval'] } } }), 'On, to me@x: buys and sells, orders waiting for you');
  assert.equal(pluginRecap('notify-email', { status: { email: { configured: true, on: true, to: 'me@x', events: [] } } }), 'On, to me@x: nothing chosen');
});

test('its ui/index.jsx brings the Settings form and the recap', () => {
  const ui = fs.readFileSync(new URL('../ui/index.jsx', import.meta.url), 'utf8');
  assert.match(ui, /export default \{ settings: EmailAlerts, recap \}/);
});
