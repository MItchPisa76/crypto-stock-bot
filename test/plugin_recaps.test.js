// Plugins tab: the one-line recap of each plugin's settings, and a settings dialog for each of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pluginRecap, hasSettings } from '../client/src/components/plugins/recaps.js';

const read = (p) => fs.readFileSync(new URL(`../client/src/${p}`, import.meta.url), 'utf8');

test('recap: a plugin nobody knows has none', () => {
  assert.equal(pluginRecap('unknown-plugin', { status: {} }), null);
});

// every plugin with settings brings its form and recap in its own ui/; their recaps are tested in their own test/recap.test.js
test('every plugin with a recap brings its own settings form, and neither the core nor the Settings tab has them', () => {
  const forms = read('components/plugins/PluginSettings.jsx');
  for (const name of ['notify-email', 'notify-telegram', 'daily-summary', 'market-close', 'paper-reset', 'stop-display', 'trade-cfd']) {
    const ui = fs.readFileSync(new URL(`../src/plugins/${name}/ui/index.jsx`, import.meta.url), 'utf8');
    assert.match(ui, /export default \{ settings: \w+, recap \}/, `${name} brings its own form and recap`);
    assert.ok(!forms.includes(`case '${name}':`), `${name} is not a core form`);
    assert.equal(hasSettings(name), false, `${name}: the core no longer knows it by name`);
    assert.equal(hasSettings(name, { [name]: { settings: () => null, recap: () => null } }), true, name);
  }
  assert.ok(!fs.existsSync(new URL('../client/src/components/plugins/AlertSettings.jsx', import.meta.url)), 'the alert forms left the core');
  assert.equal(hasSettings('other'), false);
  const panel = read('components/PluginsPanel.jsx');
  assert.match(panel, /hasSettings\(p\.name, PLUGIN_UI\)/, 'the Settings button only for plugins with a form (the plugin\'s own ui settings or colors)');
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
  assert.equal(hasSettings('notify-email', ui), false, 'not in this ui: no Settings button');
});
