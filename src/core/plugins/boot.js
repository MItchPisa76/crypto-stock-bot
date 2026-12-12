/**
 * Start-up glue: load the plugins with the core's real logger, config, venue and strategy registries.
 * Called once by the server and the terminal bot, before the trader is built (so every venue a plugin
 * adds is known before the saved asset ids are parsed).
 */
import config from '../../config.js';
import logger from '../../logger.js';
import { registerVenue } from '../../brokers/registry.js';
import { STRATEGIES, registerStrategy } from '../../strategy/registry.js';
import { registerSettingsSection } from '../../settings.js';
import { addService } from '../../secrets/catalog.js';
import { loadPlugins } from './loader.js';

// The strategy plugins were already loaded by src/strategy/index.js (so the backtester has them too):
// when the full load registers the very same strategy again, it is already there.
const addStrategy = (id, def) => { if (STRATEGIES[id] !== def) registerStrategy(id, def); };

export async function startPlugins(opts = {}) {
  const loaded = await loadPlugins({ logger, config, registerVenue, addStrategy, ...opts });
  // the plugins' settings sections join GET/POST /api/settings and the saved settings
  for (const s of loaded.registry.settings) {
    try { registerSettingsSection(s.section, s); } catch (err) { logger.error(`[PLUGINS] ${s.plugin}: ${err.message}`); }
  }
  // the plugins' cards join the Configuration section of the Settings tab (keys and passwords)
  for (const c of loaded.registry.configCards) {
    try { addService(c.service); } catch (err) { logger.error(`[PLUGINS] ${c.plugin}: ${err.message}`); }
  }
  return loaded;
}

/** The answer of GET /api/plugins: what is loaded (and what it adds), what is off and why. */
export function pluginsView({ registry, off }) {
  return {
    plugins: registry.plugins.map(p => ({
      name: p.name,
      version: p.version,
      description: p.description,
      adds: p.adds,
      tabs: registry.tabs.filter(t => t.plugin === p.name).map(({ id, label, order, kind }) => ({ id, label, order, kind })),
    })),
    off,
  };
}

/**
 * Mount the plugins' routes under /api; writes go through the dashboard token check. After a write
 * (anything but GET) has answered, `afterWrite` runs (the server sends the dashboards the new status).
 */
export function mountPluginRoutes(app, registry, requireToken, afterWrite = () => {}) {
  for (const r of registry.routes) {
    const after = (req, res, next) => { if (r.method !== 'get') res.on('finish', afterWrite); next(); };
    const chain = r.token ? [requireToken, after, r.handler] : [after, r.handler];
    app[r.method](`/api${r.path}`, ...chain);
  }
}
