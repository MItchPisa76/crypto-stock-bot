import { EMA, RSI } from 'technicalindicators';
import { lastOf } from '../../strategy/tools.js';
import { trendPullbackSignal, DEFAULTS } from './trend-pullback.js';

/** What people can change on the Strategies tab. */
export const OPTIONS = [
  { key: 'tpTrend', label: 'Trend average', type: 'int', min: 10, max: 500, hint: 'Candles in the slow EMA that sets the trend.' },
  { key: 'tpSlope', label: 'Trend slope over', type: 'int', min: 1, max: 100, hint: 'The slow EMA must be higher (or lower) than this many candles ago.' },
  { key: 'tpBand', label: 'Distance from the trend (%)', type: 'number', min: 0, max: 10, step: 0.1, hint: 'The close must be this far past the slow EMA; 0 = any distance.' },
  { key: 'tpErPeriod', label: 'Chop filter period', type: 'int', min: 5, max: 200, hint: 'Candles for the efficiency ratio (net move / all moves).' },
  { key: 'tpMinEr', label: 'Chop filter minimum', type: 'number', min: 0, max: 1, step: 0.05, hint: 'No new trade below this: 0 = off, 1 = only a straight line.' },
  { key: 'tpFast', label: 'Fast average', type: 'int', min: 2, max: 200, hint: 'Candles in the fast EMA; the pullback is over when the close is back past it.' },
  { key: 'tpRsi', label: 'RSI period', type: 'int', min: 2, max: 50, hint: 'Candles in the RSI that finds the pullback.' },
  { key: 'tpDip', label: 'Pullback RSI', type: 'number', min: 5, max: 50, step: 1, hint: 'Uptrend: the RSI went under this. Downtrend: over 100 minus this.' },
  { key: 'tpLookback', label: 'Pullback at most', type: 'int', min: 1, max: 50, hint: 'Candles ago; an older pullback no longer counts.' },
];

export const STRATEGY = {
  order: 4,
  label: 'Trend pullback',
  description: 'Trades only with a clear trend (slow EMA rising or falling, not sideways), after a pullback has ended. Mirrored for shorts.',
  defaults: DEFAULTS,
  options: OPTIONS,
  signal: trendPullbackSignal,
  warmup: (p) => p.tpTrend + p.tpSlope + 1,
  lines: (closes, p) => ({ smaFast: lastOf(EMA, p.tpFast, closes), smaSlow: lastOf(EMA, p.tpTrend, closes), rsi: lastOf(RSI, p.tpRsi, closes) }),
  lineLabels: (p) => [`EMA ${p.tpFast}`, `EMA ${p.tpTrend} trend`],
};

// Only api.addStrategy here: the backtester loads strategy plugins without the rest of the plugin API.
export default function register(api) {
  api.addStrategy('trend-pullback', STRATEGY);
}
