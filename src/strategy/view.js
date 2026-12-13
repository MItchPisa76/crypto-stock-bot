/**
 * The answer of GET /api/strategies, for the Strategies tab: every loaded strategy with its options, its
 * defaults (code < .env / bot.config.json < dashboard) and the assets using it with their values.
 */
import config from '../config.js';
import { STRATEGIES, STRATEGY_NAMES, STRATEGY_PLUGINS, resolveStrategy, fallbackStrategy, optionsOf, defaultsOf } from './registry.js';
import { savedDefaults, savedAssetValues } from './userOptions.js';

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/** `assets` = the trader's assets, `paramsOf(asset)` = getAssetParams(asset).strategy. */
export function strategiesView({ assets, paramsOf }) {
  const used = assets.map((a) => {
    const params = paramsOf(a);
    const { name, p } = resolveStrategy(params);
    const def = STRATEGIES[name];
    return {
      id: a.id,
      wanted: params.name, // what the settings ask for
      strategy: name, // what runs ('none' when no strategy is on)
      values: def ? pick(p, optionsOf(def).map((o) => o.key)) : {},
      own: def ? savedAssetValues(a.id, name) : {},
    };
  });
  return {
    defaultStrategy: config.strategy.name,
    fallback: fallbackStrategy() ?? 'none',
    strategies: STRATEGY_NAMES.map((name) => {
      const def = STRATEGIES[name];
      const keys = optionsOf(def).map((o) => o.key);
      return {
        name,
        label: def.label,
        description: def.description || '',
        plugin: STRATEGY_PLUGINS[name] || null,
        options: optionsOf(def), // its own, then the shared exit options
        codeDefaults: defaultsOf(def),
        configDefaults: pick(config.strategy, keys), // from .env / bot.config.json
        savedDefaults: savedDefaults(name), // from the dashboard
        defaults: { ...defaultsOf(def), ...pick(config.strategy, keys), ...savedDefaults(name) },
        assets: used.filter((u) => u.strategy === name).map((u) => u.id),
      };
    }),
    assets: used,
  };
}
