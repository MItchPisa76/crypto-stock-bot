import config from '../config.js';
import { strategySignal } from './index.js';

/**
 * Backward-compatible entry point: the crossover strategy (plugin strategy-crossover) with the
 * configured parameters.
 */
export function smaCrossSignal(closes, params = config.strategy, ctx = {}) {
  return strategySignal(closes, { ...params, name: 'crossover' }, ctx);
}
