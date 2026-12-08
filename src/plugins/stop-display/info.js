import { priceIn } from '../../utils/money.js';

const NAMES = { 'stop-loss': 'the stop-loss', 'trailing-stop': 'the trailing stop', 'take-profit-run': 'the drop after the take-profit' };

/** The Telegram /info line: where the bot would sell now, and why. null when there is nothing to add. */
export function infoLine(p, stop) {
  if (!stop) return null;
  if (stop.kind === 'stop-loss') return null; // /info already shows the stop-loss
  return `Sells now at ${priceIn(stop.price, p.symbol)} (${NAMES[stop.kind]}${p.stop > 0 ? `, raised from ${priceIn(p.stop, p.symbol)}` : ''})`;
}
