/**
 * The strategy registry, shared by the live bot and the backtester. The strategies themselves are plugins
 * (src/plugins/strategy-*); each registers here with api.addStrategy. A strategy reads closing prices only
 * and returns 'buy' | 'sell' | 'hold':
 *   { label, description, order, defaults, options, signal(closes, p, ctx), warmup(p), lines(closes, p), lineLabels(p) }
 * `order` places it in lists (lower first, default 100; the built-ins use 1, 2, 3).
 * `finalExit: true` = its sell is always carried out: the position signals' "On a sell signal" reaction is not asked
 * (strategy-bias: the window end is a mandatory exit). Stops and the other signals still act as usual.
 * `options` is the list of settings people may change (src/strategy/options.js). Every strategy also gets the
 * options of the position signals (src/strategy/signals.js, from the signals plugin: what a sell signal, a trend
 * turning... does to an open position): read a strategy's options and defaults through optionsOf / defaultsOf below.
 */
import { checkOptionList } from './options.js';
import { signalOptions, signalDefaults } from './signals.js';

export const STRATEGIES = {};
export const STRATEGY_NAMES = [];
/** Which plugin added each strategy: { id: pluginName }. */
export const STRATEGY_PLUGINS = {};

/** Used when no strategy plugin is on: the assets only watch prices (never a buy or a signal sale). */
export const NO_STRATEGY = Object.freeze({
  label: 'No strategy',
  description: 'Every strategy plugin is switched off, so the bot only watches prices.',
  defaults: {},
  options: [],
  signal: () => 'hold',
  warmup: () => 1,
  lines: () => ({ smaFast: null, smaSlow: null, rsi: null }),
  lineLabels: () => [],
});

/** Add a strategy (from plugin `plugin`). A name already in use is refused. */
export function registerStrategy(id, def, plugin = null) {
  if (STRATEGIES[id]) throw new Error(`Strategy "${id}" already exists`);
  for (const k of ['label', 'defaults', 'signal', 'warmup', 'lines']) if (!def?.[k]) throw new Error(`Strategy "${id}" needs ${k}`);
  checkOptionList(id, def.options || [], def.defaults);
  STRATEGIES[id] = def;
  if (plugin) STRATEGY_PLUGINS[id] = plugin;
  const at = STRATEGY_NAMES.findIndex((n) => (STRATEGIES[n].order ?? 100) > (def.order ?? 100));
  STRATEGY_NAMES.splice(at < 0 ? STRATEGY_NAMES.length : at, 0, id);
}

/** A strategy's options, then the signal options (a strategy's own option with the same key wins). */
export function optionsOf(def) {
  const own = def.options || [];
  return [...own, ...signalOptions().filter((o) => !own.some((x) => x.key === o.key))];
}

/** A strategy's defaults, with the signal defaults. */
export const defaultsOf = (def) => ({ ...signalDefaults(), ...def.defaults });

/** The strategy used for a name that is not loaded: crossover when it is on, else the first one, else none. */
export function fallbackStrategy() {
  return STRATEGIES.crossover ? 'crossover' : (STRATEGY_NAMES[0] ?? null);
}

/** { name, def, p }: the chosen strategy and its settings with defaults filled in (name 'none' when no strategy is on). */
export function resolveStrategy(strategy = {}) {
  const name = STRATEGIES[strategy.name] ? strategy.name : fallbackStrategy();
  if (!name) return { name: 'none', def: NO_STRATEGY, p: { ...strategy } };
  const def = STRATEGIES[name];
  return { name, def, p: { ...defaultsOf(def), ...strategy } };
}

export function strategySignal(closes, strategy, ctx) {
  const { def, p } = resolveStrategy(strategy);
  return def.signal(closes, p, ctx);
}

export function warmupFor(strategy) {
  const { def, p } = resolveStrategy(strategy);
  return def.warmup(p);
}

/** Two chart lines (smaFast, smaSlow) and an RSI value for the latest close. */
export function indicatorLines(closes, strategy) {
  const { def, p } = resolveStrategy(strategy);
  return def.lines(closes, p);
}

/** Is this strategy's sell always carried out (no "On a sell signal" reaction)? */
export const hasFinalExit = (strategy) => resolveStrategy(strategy).def.finalExit === true;

export function describeStrategy(strategy) {
  const { name, def, p } = resolveStrategy(strategy);
  return { name, label: def.label, lines: def.lineLabels(p) };
}
