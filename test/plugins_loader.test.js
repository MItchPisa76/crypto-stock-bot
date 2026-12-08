import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadPlugins, discoverPlugins, readChoices, planPlugins } from '../src/core/plugins/loader.js';
import { runBeforeEntry } from '../src/core/plugins/hooks.js';
import { Bus } from '../src/core/bus.js';

const DIR = path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures', 'plugins');
const logs = () => { const l = { info: [], warn: [], error: [] }; return { l, logger: { info: (m) => l.info.push(m), warn: (m) => l.warn.push(m), error: (m) => l.error.push(m) } }; };
const venues = [];
const strategies = [];
const load = (opts = {}) => {
  const { l, logger } = logs();
  return loadPlugins({ dir: DIR, choicesFile: null, env: {}, logger, config: { demo: true }, registerVenue: (v) => venues.push(v), addStrategy: (id, s) => strategies.push(id), ...opts }).then(r => ({ ...r, l }));
};

test('only enabled plugins load; off, missing needs, broken and bad ones are skipped with one line each', async () => {
  const { registry, loaded, off, l } = await load();
  assert.deepEqual(loaded, ['hello']);
  assert.deepEqual(off.map(o => o.name).sort(), ['broken', 'lonely', 'sleepy']);
  assert.match(off.find(o => o.name === 'broken').reason, /boom/);
  assert.equal(off.find(o => o.name === 'sleepy').reason, 'disabled');
  assert.ok(l.warn.some(m => /badjson.*not valid JSON/.test(m)));
  assert.ok(l.warn.some(m => /lonely needs nobody/.test(m)));
  assert.ok(l.error.some(m => /broken could not load/.test(m)));
  // the broken plugin's tab registered before it threw is gone again
  assert.deepEqual(registry.tabs.map(t => t.id), ['hello']);
  assert.deepEqual(registry.plugins.map(p => p.name), ['hello']);
});

test('a loaded plugin registers its routes, hooks, settings, tab, notifier, status line and command', async () => {
  const { registry, bus } = await load();
  assert.deepEqual(registry.routes.map(r => [r.method, r.path, r.token]), [['get', '/hello', false]]);
  assert.deepEqual(registry.settings.map(s => s.section), ['hello']);
  assert.deepEqual(registry.notifiers.map(n => n.id), ['hello']);
  assert.equal(registry.connections[0].fn()[0].label, 'Hello server');
  assert.equal(await registry.commands[0].run(), 'hello');
  assert.deepEqual(registry.addsOf('hello'), ['route GET /api/hello', 'entry check', 'settings hello', 'tab hello', 'notifier hello', 'connection status', 'command hello']);
  // events reach the plugin
  let body;
  registry.routes[0].handler({}, { json: (b) => { body = b; } });
  bus.emit('trade', { symbol: 'binance:BTC/USDT' });
  assert.deepEqual(body.seen, ['binance:BTC/USDT']);
});

test('plugins.json and the env turn plugins on and off; a listed plugin without a folder is one warning', async () => {
  const tmp = path.join(os.tmpdir(), `plugins-${process.pid}.json`);
  fs.writeFileSync(tmp, JSON.stringify({ sleepy: true, hello: false, ghost: true }));
  try {
    const { loaded, l } = await load({ choicesFile: tmp });
    assert.deepEqual(loaded, ['sleepy']);
    assert.ok(l.warn.some(m => /ghost .*folder src\/plugins\/ghost is missing/.test(m)));
    const env = await load({ choicesFile: tmp, env: { PLUGINS_ENABLED: 'hello', PLUGINS_DISABLED: 'sleepy' } });
    assert.deepEqual(env.loaded, ['hello']);
  } finally { fs.unlinkSync(tmp); }
  assert.deepEqual(readChoices({ file: null, env: { PLUGINS_DISABLED: ' a, b ,' } }), { a: false, b: false });
});

test('no plugins folder: nothing loads and nothing breaks', async () => {
  const { loaded, registry } = await load({ dir: path.join(DIR, 'does-not-exist') });
  assert.deepEqual(loaded, []);
  assert.equal(registry.plugins.length, 0);
  assert.deepEqual(discoverPlugins(path.join(DIR, 'nope')), []);
});

test('needs: a plugin loads after the ones it needs, and chains of missing needs switch off', () => {
  const p = (name, needs = []) => ({ name, needs, enabledByDefault: true });
  const { on, off } = planPlugins([p('a', ['b']), p('b'), p('c', ['d']), p('d', ['zzz'])], {});
  assert.deepEqual(on.map(x => x.name), ['b', 'a']);
  assert.deepEqual(off.map(x => x.name).sort(), ['c', 'd']);
});

test('beforeEntry: any no blocks, the smallest scale wins, scale cannot grow, a failing hook does nothing', () => {
  const hooks = [
    { plugin: 'a', fn: () => ({ scale: 0.8, reasons: ['a'] }) },
    { plugin: 'b', fn: () => ({ scale: 3 }) },
    { plugin: 'c', fn: () => { throw new Error('no data'); } },
    { plugin: 'd', fn: () => undefined },
    { plugin: 'e', fn: () => ({ scale: 0.5, notes: ['e'] }) },
  ];
  const errors = [];
  const r = runBeforeEntry(hooks, {}, { onError: (p) => errors.push(p) });
  assert.deepEqual(r, { allow: true, scale: 0.5, reasons: ['a'], notes: ['c: skipped (no data)', 'e'] });
  assert.deepEqual(errors, ['c']);
  assert.equal(runBeforeEntry([...hooks, { plugin: 'f', fn: () => ({ allow: false, reasons: ['f'] }) }], {}).allow, false);
  assert.equal(runBeforeEntry([{ plugin: 'g', fn: () => ({ scale: -1 }) }], {}).scale, 0);
});

test('the bus calls listeners in order and a failing listener does not stop the others', () => {
  const errors = [];
  const bus = new Bus({ onError: (e, err) => errors.push(`${e}: ${err.message}`) });
  const got = [];
  bus.on('x', () => got.push(1));
  const stop = bus.on('x', () => { throw new Error('bad'); });
  bus.on('x', (d) => got.push(d));
  bus.emit('x', 2);
  stop();
  bus.emit('x', 3);
  assert.deepEqual(got, [1, 2, 1, 3]);
  assert.deepEqual(errors, ['x: bad']);
});

test('the plugin API refuses bad input with the plugin name in the message', async () => {
  const { makePluginApi } = await import('../src/core/pluginApi.js');
  const { PluginRegistry } = await import('../src/core/plugins/registry.js');
  const registry = new PluginRegistry();
  registry.plugins.push({ name: 'x', adds: [] });
  const api = makePluginApi({ plugin: { name: 'x' }, registry, bus: new Bus(), logger: {}, config: {}, registerVenue() {}, addStrategy() {} });
  assert.throws(() => api.route('patch', '/a', () => {}), /plugin x: route method/);
  assert.throws(() => api.route('get', 'a', () => {}), /must start with \//);
  assert.throws(() => api.beforeEntry('nope'), /plugin x: beforeEntry needs a function/);
  assert.throws(() => api.command('Bad Name', { run() {} }), /bad command name/);
  assert.equal(Object.isFrozen(api), true);
  api.route('post', '/a', () => {});
  assert.equal(registry.routes[0].token, true); // writes need the dashboard token by default
});

test('the core never imports a plugin', () => {
  const src = path.resolve(DIR, '..', '..', '..', 'src');
  const pluginsDir = path.join(src, 'plugins') + path.sep;
  const offenders = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (`${p}${path.sep}` !== pluginsDir) walk(p); continue; }
      if (!/\.(m?js)$/.test(p)) continue;
      const text = fs.readFileSync(p, 'utf8');
      for (const m of text.matchAll(/(?:from\s+|import\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
        if (path.resolve(path.dirname(p), m[1]).startsWith(pluginsDir)) offenders.push(`${path.relative(src, p)} -> ${m[1]}`);
      }
    }
  };
  walk(src);
  assert.deepEqual(offenders, []);
});

test('registerStrategy adds a strategy once and checks its parts', async () => {
  const { registerStrategy, STRATEGIES, STRATEGY_NAMES } = await import('../src/strategy/index.js');
  assert.throws(() => registerStrategy('crossover', STRATEGIES.crossover), /already exists/);
  assert.throws(() => registerStrategy('half', { label: 'x' }), /needs defaults/);
  const def = { ...STRATEGIES.crossover, label: 'Test copy' };
  registerStrategy('test-copy', def);
  assert.equal(STRATEGIES['test-copy'], def);
  assert.ok(STRATEGY_NAMES.includes('test-copy'));
  delete STRATEGIES['test-copy'];
  STRATEGY_NAMES.splice(STRATEGY_NAMES.indexOf('test-copy'), 1);
});

test('chatCommand: Telegram commands from plugins are checked, listed and shown in what the plugin adds', async () => {
  const { makePluginApi } = await import('../src/core/pluginApi.js');
  const { PluginRegistry } = await import('../src/core/plugins/registry.js');
  const registry = new PluginRegistry();
  registry.plugins.push({ name: 'x', adds: [] });
  const api = makePluginApi({ plugin: { name: 'x' }, registry, bus: new Bus(), logger: {}, config: {}, registerVenue() {}, addStrategy() {} });
  assert.throws(() => api.chatCommand('Bad', { run() {} }), /plugin x: bad chat command/);
  assert.throws(() => api.chatCommand('a', { run() {} }), /bad chat command/, 'at least two letters');
  assert.throws(() => api.chatCommand('ok_cmd', { run: 'nope' }), /plugin x/);
  assert.throws(() => api.chatCommand('ok_cmd', { run() {}, confirm: 'nope' }), /plugin x/);
  const run = () => 'done';
  api.chatCommand('reset_it', { description: 'Reset it', confirm: () => 'sure?', run });
  const list = api.chatCommands();
  assert.deepEqual(list.map(c => [c.plugin, c.name, c.description]), [['x', 'reset_it', 'Reset it']]);
  assert.equal(list[0].run, run);
  list.pop();
  assert.equal(api.chatCommands().length, 1, 'a copy of the list');
  assert.deepEqual(registry.plugins[0].adds, ['Telegram command /reset_it']);
});

test('chatInfo: plugins add /info lines; a missing function is refused; the list is a copy', async () => {
  const { makePluginApi } = await import('../src/core/pluginApi.js');
  const { PluginRegistry } = await import('../src/core/plugins/registry.js');
  const registry = new PluginRegistry();
  registry.plugins.push({ name: 'y', adds: [] });
  const api = makePluginApi({ plugin: { name: 'y' }, registry, bus: new Bus(), logger: {}, config: {}, registerVenue() {}, addStrategy() {} });
  assert.throws(() => api.chatInfo('nope'), /plugin y/);
  const fn = (p) => `line for ${p.symbol}`;
  api.chatInfo(fn);
  const list = api.chatInfoLines();
  assert.deepEqual(list.map(l => [l.plugin, l.fn]), [['y', fn]]);
  list.pop();
  assert.equal(api.chatInfoLines().length, 1);
  assert.deepEqual(registry.plugins[0].adds, ['Telegram /info line']);
  registry.forget('y');
  assert.equal(registry.chatInfo.length, 0, 'a plugin that fails to load leaves no /info line behind');
});
