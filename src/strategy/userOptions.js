/**
 * The strategy options people set in the dashboard, saved with the settings (key `strategyOptions`):
 *   defaults  { strategy: { key: value } }              new defaults for every asset using that strategy
 *   assets    { assetId: { strategy: { key: value } } } one asset's own values, per strategy (switching
 *                                                        strategy and back keeps them)
 * Values are checked against the strategy's option list. Values for a strategy that is not loaded (its
 * plugin is off) are kept unchanged and saved again, so they come back with the plugin.
 *
 * Priority of one option, weakest first: the strategy's code default < STRATEGY_* in .env / "strategy" in
 * bot.config.json < dashboard default < the asset's "strategy" in bot.config.json < the asset's dashboard value.
 */
import { STRATEGIES } from './registry.js';
import { checkOptions } from './options.js';

let saved = { defaults: {}, assets: {} };

const copy = (o) => JSON.parse(JSON.stringify(o));
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v && Object.keys(v).length));

/** The dashboard defaults of one strategy ({} when none). */
export const savedDefaults = (strategy) => ({ ...(saved.defaults[strategy] || {}) });

/** One asset's own dashboard values for one strategy ({} when none). */
export const savedAssetValues = (id, strategy) => ({ ...(saved.assets[id]?.[strategy] || {}) });

/** Every asset with its own values for this strategy: { assetId: { key: value } }. */
export function assetsWithValues(strategy) {
  const out = {};
  for (const [id, per] of Object.entries(saved.assets)) if (per[strategy] && Object.keys(per[strategy]).length) out[id] = { ...per[strategy] };
  return out;
}

/**
 * Replace the dashboard values of one strategy: its defaults (no `id`) or one asset's values. `values` is
 * the complete set ({} or null = back to the defaults). Throws a plain message for a bad value.
 */
export function setStrategyOptions({ strategy, id = null, values }) {
  const def = STRATEGIES[strategy];
  if (!def) throw new Error(`There is no strategy called "${strategy}" (is its plugin on?)`);
  const checked = checkOptions(def, values || {});
  if (id) {
    saved.assets[id] = clean({ ...(saved.assets[id] || {}), [strategy]: checked });
    saved.assets = clean(saved.assets);
  } else {
    saved.defaults = clean({ ...saved.defaults, [strategy]: checked });
  }
  return checked;
}

export const snapshotStrategyOptions = () => copy(saved);

/** Load the saved values; a bad value of a loaded strategy is dropped, the rest kept. */
export function restoreStrategyOptions(s) {
  saved = { defaults: {}, assets: {} };
  if (!s || typeof s !== 'object') return;
  const keep = (strategy, values) => {
    if (!values || typeof values !== 'object') return {};
    const def = STRATEGIES[strategy];
    if (!def) return copy(values); // plugin off: kept as it was
    const out = {};
    for (const [k, v] of Object.entries(values)) { try { Object.assign(out, checkOptions(def, { [k]: v })); } catch { /* dropped */ } }
    return out;
  };
  for (const [strategy, values] of Object.entries(s.defaults || {})) saved.defaults[strategy] = keep(strategy, values);
  for (const [id, per] of Object.entries(s.assets || {})) {
    saved.assets[id] = {};
    for (const [strategy, values] of Object.entries(per || {})) saved.assets[id][strategy] = keep(strategy, values);
    saved.assets[id] = clean(saved.assets[id]);
  }
  saved.defaults = clean(saved.defaults);
  saved.assets = clean(saved.assets);
}
