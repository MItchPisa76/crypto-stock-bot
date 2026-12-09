/**
 * trade-cfd plugin: lets an asset go short in paper trading and backtests (a CFD sells first and buys back later).
 * It only says which way each asset may trade; the short positions themselves (stop above the entry,
 * liquidation, fees) are in the core executor, and real money stays long (the core ignores this for it).
 */
import { defaultsFromEnv, validate, directionOf } from './settings.js';

export default function register(api) {
  const current = api.setting('cfd', { defaults: defaultsFromEnv(), validate });
  api.direction((asset) => directionOf(current(), asset));
  // a stock CFD is traded on margin: the Open position form offers leverage for stocks too (paper, same ceiling)
  api.leverage(() => true);
}
