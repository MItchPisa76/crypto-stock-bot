// Plugins tab: the one-line recap of each plugin's settings, and a settings dialog for each of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pluginRecap, hasSettings } from '../client/src/components/plugins/recaps.js';

const read = (p) => fs.readFileSync(new URL(`../client/src/${p}`, import.meta.url), 'utf8');

test('recap: email alerts, not set up / off / on with the chosen alerts', () => {
  assert.equal(pluginRecap('notify-email', { status: {} }), null, 'plugin off: no email status');
  assert.equal(pluginRecap('notify-email', { status: { email: { configured: false } } }), 'Not set up yet (SMTP settings in .env)');
  assert.equal(pluginRecap('notify-email', { status: { email: { configured: true, on: false } } }), 'Off');
  assert.equal(pluginRecap('notify-email', { status: { email: { configured: true, on: true, to: 'me@x', events: ['trade', 'approval'] } } }), 'On, to me@x: buys and sells, orders waiting for you');
  assert.equal(pluginRecap('notify-email', { status: { email: { configured: true, on: true, to: 'me@x', events: [] } } }), 'On, to me@x: nothing chosen');
});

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

test('recap: daily summary, by which channels', () => {
  const ch = (email, telegram) => ({ email: { configured: true, on: true, daily: email }, telegram: { configured: true, on: true, daily: telegram } });
  assert.equal(pluginRecap('daily-summary', { status: { daily: { time: '23:55', tz: 'Europe/Rome', channels: ch(true, true) } } }), 'At 23:55 (Europe/Rome) by email and in Telegram');
  assert.equal(pluginRecap('daily-summary', { status: { daily: { time: '23:55', tz: 'Europe/Rome', channels: ch(false, true) } } }), 'At 23:55 (Europe/Rome) in Telegram');
  assert.equal(pluginRecap('daily-summary', { status: { daily: { time: '22:00', tz: 'UTC', channels: ch(false, false) } } }), 'At 22:00, but no channel sends it');
  const offChannel = { email: { configured: true, on: false, daily: true } };
  assert.equal(pluginRecap('daily-summary', { status: { daily: { time: '22:00', tz: 'UTC', channels: offChannel } } }), 'At 22:00, but no channel sends it', 'email alerts off: not sent by email');
});

test('recap: a plugin nobody knows has none', () => {
  assert.equal(pluginRecap('unknown-plugin', { status: {} }), null);
});

// market-close, paper-reset, stop-display and trade-cfd: their recaps are tested in their own test/recap.test.js
test('every plugin with a recap has a settings form in its dialog, and the Settings tab no longer has them', () => {
  const forms = read('components/plugins/PluginSettings.jsx');
  for (const name of ['notify-email', 'notify-telegram', 'daily-summary']) {
    assert.equal(hasSettings(name), true, name);
    assert.ok(forms.includes(`case '${name}':`), `${name} has a form`);
  }
  // the others bring form and recap in their own ui/index.jsx; the core no longer knows them by name
  for (const name of ['market-close', 'paper-reset', 'stop-display', 'trade-cfd']) {
    const ui = fs.readFileSync(new URL(`../src/plugins/${name}/ui/index.jsx`, import.meta.url), 'utf8');
    assert.match(ui, /export default \{ settings: \w+, recap \}/, `${name} brings its own form and recap`);
    assert.ok(!forms.includes(`case '${name}':`), `${name} left the core forms`);
    assert.equal(hasSettings(name, { [name]: { settings: () => null, recap: () => null } }), true, name);
  }
  assert.equal(hasSettings('other'), false);
  const panel = read('components/PluginsPanel.jsx');
  assert.match(panel, /hasSettings\(p\.name, PLUGIN_UI\)/, 'the Settings button only for plugins with a form (core form or the plugin\'s own ui settings)');
  assert.match(panel, /p\.loaded && hasSettings/, 'and only while the plugin is loaded');
  const settings = read('components/SettingsPanel.jsx');
  for (const gone of ['MarketClose', 'PaperReset', 'EmailAlerts', 'TelegramAlerts', 'DailySummary']) assert.ok(!settings.includes(`<${gone}`), `${gone} left the Settings tab`);
  assert.match(settings, /Plugins tab/, 'the Settings tab points to the Plugins tab');
});

test('a plugin can bring its own Settings form and recap line from its ui code (chart plugins)', () => {
  const Form = () => null;
  const ui = { 'chart-x': { settings: Form, recap: ({ status }) => `Draws ${status.n}` }, 'chart-y': { charts: {} } };
  assert.equal(hasSettings('chart-x', ui), true);
  assert.equal(hasSettings('chart-y', ui), false, 'no settings export: no Settings button');
  assert.equal(pluginRecap('chart-x', { status: { n: 3 } }, ui), 'Draws 3');
  assert.equal(pluginRecap('chart-y', { status: {} }, ui), null);
  assert.equal(hasSettings('notify-email', ui), true, 'the core forms still count');
});
