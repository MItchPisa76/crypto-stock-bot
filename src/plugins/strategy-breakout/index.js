import { RSI } from 'technicalindicators';
import { lastOf, highest, lowest } from '../../strategy/tools.js';
import { breakoutSignal, BREAKOUT_DEFAULTS } from './breakout.js';

export const OPTIONS = [
  { key: 'breakoutEntry', label: 'Buy above the high of', type: 'int', min: 2, max: 500, hint: 'Candles: buy when the close beats their highest close.' },
  { key: 'breakoutExit', label: 'Sell below the low of', type: 'int', min: 2, max: 500, hint: 'Candles: sell when the close falls under their lowest close.' },
  { key: 'breakoutTrend', label: 'Trend filter', type: 'int', min: 0, max: 500, hint: 'Only buy above the EMA of this many candles (0 = off).' },
];

export const STRATEGY = {
  order: 2,
  label: 'Breakout',
  description: 'Buys when the price closes above its recent high; sells when it closes below its recent low.',
  defaults: BREAKOUT_DEFAULTS,
  options: OPTIONS,
  signal: breakoutSignal,
  warmup: (p) => Math.max(p.breakoutEntry, p.breakoutExit) + 2 + (p.breakoutTrend > 0 ? p.breakoutTrend : 0),
  lines(closes, p) {
    const ok = closes.length > Math.max(p.breakoutEntry, p.breakoutExit);
    return {
      smaFast: ok ? lowest(closes.slice(-p.breakoutExit - 1, -1)) : null, // sell below this
      smaSlow: ok ? highest(closes.slice(-p.breakoutEntry - 1, -1)) : null, // buy above this
      rsi: lastOf(RSI, 14, closes),
    };
  },
  lineLabels: (p) => [`Low of ${p.breakoutExit}`, `High of ${p.breakoutEntry}`],
};

export default function register(api) {
  api.addStrategy('breakout', STRATEGY);
}
