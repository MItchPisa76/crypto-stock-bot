/**
 * The strategies: the registry (registry.js) with the switched-on strategy plugins already loaded.
 * Import strategies from here. The plugins are loaded once, when this module is first imported (a top-level
 * await), so the bot, the backtester, its workers and the tests all see the same list.
 */
import { loadStrategyPlugins } from './loadPlugins.js';

export { STRATEGIES, STRATEGY_NAMES, NO_STRATEGY, registerStrategy, fallbackStrategy, resolveStrategy, strategySignal, warmupFor, indicatorLines, describeStrategy, hasFinalExit, optionsOf, defaultsOf } from './registry.js';
export { checkOptions } from './options.js';

await loadStrategyPlugins();
