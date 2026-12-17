/**
 * Buy and hold as a strategy: with no position it buys, with one it holds. It never asks to sell, so a
 * position ends only through the core's stop-loss, take-profit, trailing stop, risk limits or a manual close.
 * After such an exit it stays out: the core's re-entry rule waits for the buy signal to go away once, and
 * this one never does. A restart of the bot (or a fresh paper account) clears that rule, so it buys again then.
 * Not the same as the "Buy and hold" line in the strategy comparison: that one has no stops and no fees but two.
 */
export function holdSignal(closes, _p, ctx = {}) {
  if (!closes.length) return 'hold';
  return ctx.inPosition ? 'hold' : 'buy';
}
