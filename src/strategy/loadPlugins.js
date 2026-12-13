/**
 * Loads the strategy plugins (group "strategies" in plugin.json) that are switched on, so the backtester,
 * its workers and the tests have the same strategies as the bot without starting the other plugins.
 * A plugin of this group may only call api.addStrategy or api.addSignals (the signals plugin) here. Uses discover.js, not the full
 * loader, so there is no circular import with settings.js.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHOICES_FILE, PLUGINS_DIR, discoverPlugins, planPlugins, readChoices } from '../core/plugins/discover.js';
import { registerStrategy } from './registry.js';
import { registerSignals } from './signals.js';

const ID = /^[a-z][a-z0-9-]{0,39}$/;

export async function loadStrategyPlugins({ dir = PLUGINS_DIR, file = CHOICES_FILE, env = process.env, warn = (m) => console.warn(m) } = {}) {
  const found = discoverPlugins(dir);
  const { on } = planPlugins(found, readChoices({ file, env }));
  const loaded = [];
  for (const p of on.filter((x) => x.group === 'strategies')) {
    try {
      const mod = await import(pathToFileURL(path.join(p.dir, 'index.js')).href);
      const api = Object.freeze({
        name: p.name,
        addStrategy(id, def) { if (!ID.test(id)) throw new Error(`bad strategy id "${id}"`); registerStrategy(id, def, p.name); },
        addSignals(def) { registerSignals(def, p.name); },
      });
      await mod.default(api);
      loaded.push(p.name);
    } catch (err) {
      warn(`[STRATEGY] plugin ${p.name} could not load (${err.message}): skipped`);
    }
  }
  return loaded;
}
