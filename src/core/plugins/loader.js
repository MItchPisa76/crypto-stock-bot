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
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Bus } from '../bus.js';
import { PluginRegistry } from './registry.js';
import { makePluginApi } from '../pluginApi.js';

import { CHOICES_FILE, PLUGINS_DIR, currenciesOff, discoverPlugins, planPlugins, readChoices } from './discover.js';

// kept here too, so existing imports from loader.js keep working
export { CHOICES_FILE, GROUPS, PLUGINS_DIR, ROOT, currenciesOff, discoverPlugins, planPlugins, readChoices } from './discover.js';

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
  registry.currenciesOff = currenciesOff(found, off); // before loading: only the user's choice counts, not a failed load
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
