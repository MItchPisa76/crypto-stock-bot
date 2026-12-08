import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pluginList, saveChoice } from '../src/core/plugins/choices.js';
import { loadPlugins } from '../src/core/plugins/loader.js';
import { pluginsView } from '../src/core/plugins/boot.js';

// the same fixture plugins as the loader tests: hello (on), sleepy (off by default), lonely (needs a missing
// plugin), broken (register throws), badjson (not a plugin)
const DIR = path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures', 'plugins');
const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-choices-')), 'plugins.json');
const row = (list, name) => list.find(p => p.name === name);

test('plugins tab list: every plugin found, loaded now, saved choice, .env choice and the next start', () => {
  const file = tmpFile();
  const list = pluginList({ loaded: ['hello'], dir: DIR, file, env: {} });
  assert.deepEqual(list.map(p => p.name), ['broken', 'hello', 'lonely', 'sleepy'], 'badjson is not listed');
  assert.deepEqual(row(list, 'hello'), {
    name: 'hello', version: row(list, 'hello').version, description: row(list, 'hello').description, needs: [],
    enabledByDefault: true, group: 'other', loaded: true, saved: null, env: null, next: true, nextReason: null,
  });
  assert.equal(row(list, 'sleepy').next, false);
  assert.equal(row(list, 'sleepy').nextReason, 'disabled');
  assert.equal(row(list, 'lonely').next, false);
  assert.match(row(list, 'lonely').nextReason, /^needs /);
  assert.equal(row(list, 'broken').loaded, false, 'a plugin that failed to load is not loaded');
});

test('switching a plugin saves plugins.json, keeps the other choices and applies at the next start', async () => {
  const file = tmpFile();
  fs.writeFileSync(file, JSON.stringify({ other: true }));
  const r = saveChoice('sleepy', true, { loaded: ['hello'], dir: DIR, file, env: {} });
  assert.equal(r.saved, true);
  assert.equal(r.next, true);
  assert.equal(r.loaded, false, 'not loaded until the bot starts again');
  saveChoice('hello', false, { dir: DIR, file, env: {} });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { other: true, sleepy: true, hello: false });
  assert.equal(fs.existsSync(`${file}.tmp`), false, 'no temporary file left behind');
  // the loader reads what the tab wrote
  const logger = { info() {}, warn() {}, error() {} };
  const { loaded } = await loadPlugins({ dir: DIR, choicesFile: file, env: {}, logger, config: { demo: true }, registerVenue() {}, addStrategy() {} });
  assert.deepEqual(loaded, ['sleepy']);
});

test('.env wins over the switch and is shown as such', () => {
  const file = tmpFile();
  const env = { PLUGINS_DISABLED: 'hello', PLUGINS_ENABLED: 'sleepy' };
  saveChoice('hello', true, { dir: DIR, file, env });
  const list = pluginList({ dir: DIR, file, env });
  assert.equal(row(list, 'hello').saved, true);
  assert.equal(row(list, 'hello').env, 'disabled');
  assert.equal(row(list, 'hello').next, false, '.env decides');
  assert.equal(row(list, 'sleepy').env, 'enabled');
  assert.equal(row(list, 'sleepy').next, true);
  assert.equal(row(pluginList({ dir: DIR, file, env: { PLUGINS_ENABLED: 'hello', PLUGINS_DISABLED: 'hello' } }), 'hello').env, 'disabled', 'disabled wins, as in the loader');
});

test('bad requests are refused with a plain message and change nothing; a broken plugins.json is replaced', () => {
  const file = tmpFile();
  assert.throws(() => saveChoice('nobody', true, { dir: DIR, file }), /no plugin called "nobody"/);
  assert.throws(() => saveChoice('../hello', true, { dir: DIR, file }), /no plugin called/);
  for (const bad of [1, 'true', null, undefined]) assert.throws(() => saveChoice('hello', bad, { dir: DIR, file }), /must be true or false/);
  assert.equal(fs.existsSync(file), false);
  fs.writeFileSync(file, '{ not json');
  assert.equal(row(pluginList({ dir: DIR, file, env: {} }), 'hello').saved, null, 'a broken file reads as no choices');
  saveChoice('hello', false, { dir: DIR, file, env: {} });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { hello: false });
});

test('GET /api/plugins keeps its fields: plugins and off', async () => {
  const logger = { info() {}, warn() {}, error() {} };
  const loaded = await loadPlugins({ dir: DIR, choicesFile: null, env: {}, logger, config: { demo: true }, registerVenue() {}, addStrategy() {} });
  const view = pluginsView(loaded);
  assert.deepEqual(Object.keys(view).sort(), ['off', 'plugins']);
  assert.deepEqual(Object.keys(view.plugins[0]).sort(), ['adds', 'description', 'name', 'tabs', 'version']);
});

test('groups: from plugin.json, an unknown or missing group is "other"; every bundled plugin has a known group', async () => {
  const { discoverPlugins, GROUPS } = await import('../src/core/plugins/loader.js');
  assert.deepEqual(GROUPS, ['strategies', 'connections', 'alerts', 'display', 'trading', 'other']);
  for (const p of discoverPlugins(DIR)) assert.equal(p.group, 'other', `${p.name}: fixture without a group`);
  for (const p of discoverPlugins()) assert.notEqual(p.group, 'other', `${p.name} needs a "group" in its plugin.json`);
});
