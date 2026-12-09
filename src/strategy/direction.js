import { strategySignal } from './index.js';

/**
 * Long and short with the same strategies. A strategy answers 'buy' / 'sell' / 'hold' for a long
 * (inPosition = holding one). A short is its mirror: it opens when the strategy would SELL a long, and it
 * closes when the strategy would BUY. So no strategy needs to know about shorts.
 *
 * direction (per asset, from a plugin such as trade-cfd; without one it is always 'long', as before):
 *   'long'  buys only, as always    'short'  shorts only    'both'  a buy signal goes long, else a sell signal goes short
 */
export const DIRECTIONS = ['long', 'short', 'both'];

/** With no position: 'buy' (open a long), 'short' (open a short) or null. */
export function entrySignal(closes, params, direction = 'long') {
  if (direction !== 'short' && strategySignal(closes, params, { inPosition: false }) === 'buy') return 'buy';
  if (direction !== 'long' && strategySignal(closes, params, { inPosition: true }) === 'sell') return 'short';
  return null;
}

/** With a position: 'exit' when the strategy says so (a sell for a long, a buy for a short), else 'hold'. */
export function positionSignal(closes, params, pos) {
  if (pos.short) return strategySignal(closes, params, { inPosition: false }) === 'buy' ? 'exit' : 'hold';
  return strategySignal(closes, params, { inPosition: true }) === 'sell' ? 'exit' : 'hold';
}
