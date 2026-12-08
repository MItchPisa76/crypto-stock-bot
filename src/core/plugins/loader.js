/**
 * Finds the plugins (src/plugins/<name>/plugin.json), decides which are on and loads only those.
 *
 * Which plugins are on, from weakest to strongest:
 *   1. "enabledByDefault" in each plugin.json
 *   2. plugins.json in the bot folder (optional, not in git): { "news": false, "my-plugin": true }
 *   3. PLUGINS_DISABLED / PLUGINS_ENABLED in .env: comma-separated names
 * A plugin that is off is not imported at all. A name listed in 2 or 3 without a folder, a plugin whose
 * "needs" are not loaded, or one whose register() throws is skipped with one log line: the bot still starts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Bus } from '../bus.js';
import { PluginRegistry } from './registry.js';
import { makePluginApi } from '../pluginApi.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const PLUGINS_DIR = path.join(ROOT, 'src', 'plugins');
export const CHOICES_FILE = path.join(ROOT, 'plugins.json');

const NAME = /^[a-z][a-z0-9-]{0,39}$/;
/** The sections of the Plugins tab, in this order. A plugin.json without a known "group" goes under "other". */
export const GROUPS = ['strategies', 'connections', 'alerts', 'display', 'trading', 'other'];
const list = (text) => String(text || '').split(',').map(s => s.trim()).filter(Boolean);

/** Every plugin folder with a readable plugin.json: [{ name, version, description, needs, settings, enabledByDefault, group, dir }]. */
export function discoverPlugins(dir = PLUGINS_DIR, { warn = () => {} } = {}) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(dir, entry.name, 'plugin.json');
    if (!fs.existsSync(file)) continue; // not a plugin (e.g. a shared helper folder)
    let m;
    try { m = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) { warn(`Plugin ${entry.name}: plugin.json is not valid JSON (${err.message}), skipped`); continue; }
    if (m.name !== entry.name || !NAME.test(m.name)) { warn(`Plugin folder ${entry.name}: plugin.json "name" must be "${entry.name}", skipped`); continue; }
    out.push({
      name: m.name,
      version: String(m.version || '0.0.0'),
      description: String(m.description || ''),
      needs: Array.isArray(m.needs) ? m.needs.map(String) : [],
      settings: m.settings && typeof m.settings === 'object' ? m.settings : {},
      enabledByDefault: m.enabledByDefault !== false,
      group: GROUPS.includes(m.group) ? m.group : 'other',
      dir: path.join(dir, entry.name),
    });
  }
  return out;
}

/** The user's choices: plugins.json then the env. Returns { name: true|false }. */
export function readChoices({ file = CHOICES_FILE, env = process.env, warn = () => {} } = {}) {
  const choices = {};
  if (file && fs.existsSync(file)) {
    try {
      const o = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const [k, v] of Object.entries(o || {})) if (typeof v === 'boolean') choices[k] = v;
    } catch (err) {
      warn(`plugins.json is not valid JSON (${err.message}): using each plugin's default`);
    }
  }
  for (const n of list(env.PLUGINS_ENABLED)) choices[n] = true;
  for (const n of list(env.PLUGINS_DISABLED)) choices[n] = false;
  return choices;
}

/** Which plugins are on, with the reason each other one is off. */
export function planPlugins(found, choices, { warn = () => {} } = {}) {
  const byName = new Map(found.map(p => [p.name, p]));
  for (const n of Object.keys(choices)) if (!byName.has(n)) warn(`Plugin ${n} is listed in plugins.json or .env but its folder src/plugins/${n} is missing: skipped`);
  const on = found.filter(p => choices[p.name] ?? p.enabledByDefault);
  const off = found.filter(p => !on.includes(p)).map(p => ({ name: p.name, reason: 'disabled' }));
  // a plugin whose needs are not on is off too (repeat until nothing changes, for chains)
  let ready = on;
  for (let changed = true; changed;) {
    changed = false;
    const names = new Set(ready.map(p => p.name));
    for (const p of ready) {
      const missing = p.needs.filter(n => !names.has(n));
      if (missing.length) {
        warn(`Plugin ${p.name} needs ${missing.join(', ')}, which ${missing.length === 1 ? 'is' : 'are'} not enabled: skipped`);
        off.push({ name: p.name, reason: `needs ${missing.join(', ')}` });
        ready = ready.filter(x => x !== p);
        changed = true;
        break;
      }
    }
  }
  return { on: orderByNeeds(ready), off };
}

/** Plugins a plugin needs are loaded before it; otherwise alphabetical. */
function orderByNeeds(plugins) {
  const out = [];
  const byName = new Map(plugins.map(p => [p.name, p]));
  const visit = (p, seen = new Set()) => {
    if (out.includes(p) || seen.has(p.name)) return;
    seen.add(p.name);
    for (const n of p.needs) if (byName.has(n)) visit(byName.get(n), seen);
    out.push(p);
  };
  for (const p of plugins) visit(p);
  return out;
}

/**
 * Load the enabled plugins and call their register(api). `deps` are the core pieces the API hands out
 * (logger, config, registerVenue, addStrategy). Returns { registry, bus, loaded, off }.
 */
export async function loadPlugins({ dir = PLUGINS_DIR, choicesFile = CHOICES_FILE, env = process.env, logger, config, registerVenue, addStrategy } = {}) {
  const warn = (m) => logger.warn(`[PLUGINS] ${m}`);
  const registry = new PluginRegistry();
  const bus = new Bus({ onError: (event, err) => logger.error(`[PLUGINS] a listener of "${event}" failed: ${err.message}`) });
  const found = discoverPlugins(dir, { warn });
  const { on, off } = planPlugins(found, readChoices({ file: choicesFile, env, warn }), { warn });
  const loaded = [];
  for (const p of on) {
    registry.plugins.push({ name: p.name, version: p.version, description: p.description, dir: p.dir, adds: [] });
    try {
      const mod = await import(pathToFileURL(path.join(p.dir, 'index.js')).href);
      if (typeof mod.default !== 'function') throw new Error('index.js must export default function register(api)');
      await mod.default(makePluginApi({ plugin: p, registry, bus, logger, config, registerVenue, addStrategy }));
      loaded.push(p.name);
    } catch (err) {
      logger.error(`[PLUGINS] ${p.name} could not load (${err.message}): skipped`);
      registry.forget(p.name); // drop what it registered before failing
      off.push({ name: p.name, reason: `failed: ${err.message}` });
    }
  }
  if (loaded.length) logger.info(`[PLUGINS] loaded: ${loaded.join(', ')}`);
  return { registry, bus, loaded, off };
}
