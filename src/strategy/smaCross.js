import config from '../config.js';
import { crossoverSignal } from './crossover.js';

/**
 * Backward-compatible entry point (used by the backtester).
 * Uses the configured strategy parameters; see strategy/crossover.js.
 */
export function smaCrossSignal(closes, params = config.strategy, ctx = {}) {
  return crossoverSignal(closes, params, ctx);
}
