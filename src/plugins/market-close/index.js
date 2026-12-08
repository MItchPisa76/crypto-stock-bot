/**
 * market-close plugin: before a market closes, sell the open paper positions on it and stop new paper buys.
 * Real-money positions are never touched (they keep their exchange stop and the live desk's rules).
 */
import { inCloseWindow } from './closeTime.js';
import { defaultsFromEnv, validate } from './settings.js';

const CHECK_EVERY_MS = 30_000;

export default function register(api) {
  const current = api.setting('marketClose', { defaults: defaultsFromEnv(), validate });

  // no new paper buys in the last minutes before the close (they would be sold again right away)
  api.beforeEntry((ctx) => {
    const s = current();
    if (!s.on || ctx.realMoney || ctx.backtest) return undefined;
    const w = inCloseWindow(ctx.asset, ctx.time, s.minutes);
    return w ? { allow: false, reasons: [`${w.market} closes in ${w.minutesLeft} min`] } : undefined;
  }, { order: 40 });

  api.onTrader((trader) => {
    const timer = setInterval(() => closeDue(trader, current(), Date.now(), api.logger), CHECK_EVERY_MS);
    timer.unref?.();
    return () => clearInterval(timer);
  });
}

/** Sell every paper position whose market closes within the chosen minutes. Returns the trades. */
export function closeDue(trader, s, now, logger) {
  if (!s.on || !trader.running()) return [];
  const trades = [];
  for (const p of trader.paperPositions()) {
    if (!p.asset) continue;
    const w = inCloseWindow(p.asset, now, s.minutes);
    if (!w) continue;
    try {
      const trade = trader.closePaper(p.id, 'market-close');
      if (trade) {
        trades.push(trade);
        logger.info(`[MARKET CLOSE] ${p.id} sold: ${w.market} closes in ${w.minutesLeft} min`);
      }
    } catch (err) {
      logger.error(`[MARKET CLOSE] ${p.id} could not be sold: ${err.message}`);
    }
  }
  return trades;
}
