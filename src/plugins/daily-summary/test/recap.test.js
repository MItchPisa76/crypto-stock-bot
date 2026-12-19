// The daily-summary plugin's own dashboard parts: recap line and Settings form in its ui/ (moved from the core).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recap } from '../ui/recap.js';

const pluginRecap = (name, data) => recap(data);

test('recap: daily summary, by which channels', () => {
  const ch = (email, telegram) => ({ email: { configured: true, on: true, daily: email }, telegram: { configured: true, on: true, daily: telegram } });
  assert.equal(pluginRecap('daily-summary', { status: { daily: { time: '23:55', tz: 'Europe/Rome', channels: ch(true, true) } } }), 'At 23:55 (Europe/Rome) by email and in Telegram');
  assert.equal(pluginRecap('daily-summary', { status: { daily: { time: '23:55', tz: 'Europe/Rome', channels: ch(false, true) } } }), 'At 23:55 (Europe/Rome) in Telegram');
  assert.equal(pluginRecap('daily-summary', { status: { daily: { time: '22:00', tz: 'UTC', channels: ch(false, false) } } }), 'At 22:00, but no channel sends it');
  const offChannel = { email: { configured: true, on: false, daily: true } };
  assert.equal(pluginRecap('daily-summary', { status: { daily: { time: '22:00', tz: 'UTC', channels: offChannel } } }), 'At 22:00, but no channel sends it', 'email alerts off: not sent by email');
});

test('its ui/index.jsx brings the Settings form and the recap', () => {
  const ui = fs.readFileSync(new URL('../ui/index.jsx', import.meta.url), 'utf8');
  assert.match(ui, /export default \{ settings: DailySummary, recap \}/);
});
