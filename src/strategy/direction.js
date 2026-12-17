import { strategySignal } from './index.js';

/**
 * Long and short with the same strategies. A strategy answers 'buy' / 'sell' / 'hold' for a long
 * (inPosition = holding one). A short is its mirror: it opens when the strategy would SELL a long, and it
 * closes when the strategy would BUY. So no strategy needs to know about shorts.
 *
 * direction (per asset, from a plugin such as trade-cfd; without one it is always 'long', as before):
 *   'long'  buys only, as always    'short'  shorts only    'both'  a buy signal goes long, else a sell signal goes short
 *
 * `when` = { time, asset, openedAt }: the candle's close time, the asset and when the position opened, for strategies
 * that trade by the clock (strategy-bias); the others ignore it. Each question also says `side`: 'long' or 'short'.
 */
export const DIRECTIONS = ['long', 'short', 'both'];

/** With no position: 'buy' (open a long), 'short' (open a short) or null. */
export function entrySignal(closes, params, direction = 'long', when = {}) {
  if (direction !== 'short' && strategySignal(closes, params, { ...when, inPosition: false, side: 'long' }) === 'buy') return 'buy';
  if (direction !== 'long' && strategySignal(closes, params, { ...when, inPosition: true, side: 'short' }) === 'sell') return 'short';
  return null;
}

/** With a position: 'exit' when the strategy says so (a sell for a long, a buy for a short), else 'hold'. */
export function positionSignal(closes, params, pos, when = {}) {
  if (pos.short) return strategySignal(closes, params, { ...when, inPosition: false, side: 'short' }) === 'buy' ? 'exit' : 'hold';
  return strategySignal(closes, params, { ...when, inPosition: true, side: 'long' }) === 'sell' ? 'exit' : 'hold';
}

/**
 * The direction an asset trades in, from the plugins' direction hooks (api.direction). No hook, a hook that
 * throws or an unknown answer = 'long', the bot's behaviour without plugins. Real money is always long:
 * short orders at a broker are not supported by the live desk.
 */
export function directionFor(hooks, asset, { live = false, onError = () => {} } = {}) {
  if (live) return 'long';
  for (const h of hooks || []) {
    try {
      const d = h.fn(asset);
      if (DIRECTIONS.includes(d)) return d;
    } catch (err) {
      onError(h.plugin, err);
    }
  }
  return 'long';
}
