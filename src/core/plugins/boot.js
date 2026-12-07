/**
 * Start-up glue: load the plugins with the core's real logger, config, venue and strategy registries.
 * Called once by the server and the terminal bot, before the trader is built (so every venue a plugin
 * adds is known before the saved asset ids are parsed).
 */
import config from '../../config.js';
import logger from '../../logger.js';
import { registerVenue } from '../../brokers/registry.js';
import { registerStrategy } from '../../strategy/index.js';
import { loadPlugins } from './loader.js';

export function startPlugins(opts = {}) {
  return loadPlugins({ logger, config, registerVenue, addStrategy: registerStrategy, ...opts });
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

/** Mount the plugins' routes under /api; writes go through the dashboard token check. */
export function mountPluginRoutes(app, registry, requireToken) {
  for (const r of registry.routes) {
    const chain = r.token ? [requireToken, r.handler] : [r.handler];
    app[r.method](`/api${r.path}`, ...chain);
  }
}
