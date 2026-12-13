// Plugins tab: the one-line recap of each plugin's settings, and a settings dialog for each of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pluginRecap, hasSettings } from '../client/src/components/plugins/recaps.js';

const read = (p) => fs.readFileSync(new URL(`../client/src/${p}`, import.meta.url), 'utf8');

test('recap: market close, from the settings', () => {
  assert.equal(pluginRecap('market-close', { settings: { marketClose: { on: true, minutes: 15 } } }), 'Sells 15 minutes before the market closes');
  assert.equal(pluginRecap('market-close', { settings: { marketClose: { on: false, minutes: 15 } } }), 'Off: positions are kept over the close');
  assert.equal(pluginRecap('market-close', { settings: null }), null, 'settings not loaded yet');
});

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

test('recap: paper reset and stop display', () => {
  assert.equal(pluginRecap('paper-reset', { status: { paperReset: {} } }), 'Statistics counted from the start');
  assert.match(pluginRecap('paper-reset', { status: { paperReset: { statsSince: Date.UTC(2026, 0, 2) } } }), /^Statistics counted since /);
  assert.equal(pluginRecap('stop-display', { status: { stopDisplay: { chart: true, table: false, telegram: true } } }), 'Current stop shown on: chart, Telegram /info');
  assert.equal(pluginRecap('stop-display', { status: { stopDisplay: { chart: false, table: false, telegram: false } } }), 'Shown nowhere (all three switched off)');
  assert.equal(pluginRecap('unknown-plugin', { status: {} }), null);
});

test('every plugin with a recap has a settings form in its dialog, and the Settings tab no longer has them', () => {
  const forms = read('components/plugins/PluginSettings.jsx');
  for (const name of ['market-close', 'notify-email', 'notify-telegram', 'daily-summary', 'paper-reset', 'stop-display', 'trade-cfd']) {
    assert.equal(hasSettings(name), true, name);
    assert.ok(forms.includes(`case '${name}':`), `${name} has a form`);
  }
  assert.equal(hasSettings('other'), false);
  const panel = read('components/PluginsPanel.jsx');
  assert.match(panel, /hasSettings\(p\.name, PLUGIN_UI\)/, 'the Settings button only for plugins with a form (core form or the plugin\'s own ui settings)');
  assert.match(panel, /p\.loaded && hasSettings/, 'and only while the plugin is loaded');
  const settings = read('components/SettingsPanel.jsx');
  for (const gone of ['MarketClose', 'PaperReset', 'EmailAlerts', 'TelegramAlerts', 'DailySummary']) assert.ok(!settings.includes(`<${gone}`), `${gone} left the Settings tab`);
  assert.match(settings, /Plugins tab/, 'the Settings tab points to the Plugins tab');
});

test('trade-cfd recap: the default direction, how many assets have their own, real money stays long', () => {
  assert.equal(pluginRecap('trade-cfd', { settings: {} }), null, 'plugin off');
  assert.equal(pluginRecap('trade-cfd', { settings: { cfd: { direction: 'long', assets: {} } } }), 'Paper: long only; real money stays long');
  assert.equal(pluginRecap('trade-cfd', { settings: { cfd: { direction: 'both', assets: { 'binance:BTC/USDT': 'short' } } } }), 'Paper: long and short, 1 asset with their own choice; real money stays long');
});

test('a plugin can bring its own Settings form and recap line from its ui code (chart plugins)', () => {
  const Form = () => null;
  const ui = { 'chart-x': { settings: Form, recap: ({ status }) => `Draws ${status.n}` }, 'chart-y': { charts: {} } };
  assert.equal(hasSettings('chart-x', ui), true);
  assert.equal(hasSettings('chart-y', ui), false, 'no settings export: no Settings button');
  assert.equal(pluginRecap('chart-x', { status: { n: 3 } }, ui), 'Draws 3');
  assert.equal(pluginRecap('chart-y', { status: {} }, ui), null);
  assert.equal(hasSettings('market-close', ui), true, 'the core forms still count');
});
