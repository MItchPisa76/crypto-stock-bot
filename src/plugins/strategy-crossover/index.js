import { SMA, EMA, RSI } from 'technicalindicators';
import { lastOf } from '../../strategy/tools.js';
import { crossoverSignal, warmupCandles, STRATEGY_DEFAULTS } from './crossover.js';

/** The options people can change (see src/strategy/options.js); keys match STRATEGY_DEFAULTS. */
export const OPTIONS = [
  { key: 'type', label: 'Average type', type: 'choice', choices: [{ value: 'sma', label: 'Simple (SMA)' }, { value: 'ema', label: 'Exponential (EMA)' }], hint: 'EMA reacts faster to new prices.' },
  { key: 'fastPeriod', label: 'Fast average', type: 'int', min: 2, max: 200, hint: 'Candles in the fast moving average.' },
  { key: 'slowPeriod', label: 'Slow average', type: 'int', min: 3, max: 400, hint: 'Candles in the slow moving average; keep it above the fast one.' },
  { key: 'entryWindow', label: 'Buy window', type: 'int', min: 1, max: 50, hint: 'Candles after the cross during which a buy is still allowed.' },
  { key: 'minGap', label: 'Minimum gap', type: 'number', min: 0, max: 5, step: 0.05, hint: 'Whipsaw filter: the gap between the averages, in average candle moves (0 = off).' },
  { key: 'gapPeriod', label: 'Gap period', type: 'int', min: 2, max: 200, hint: 'Candles used for the average candle move.' },
  { key: 'trendPeriod', label: 'Trend filter', type: 'int', min: 0, max: 400, hint: 'Only buy above the EMA of this many candles (0 = off).' },
  { key: 'rsiPeriod', label: 'RSI period', type: 'int', min: 2, max: 100, hint: 'Candles in the RSI.' },
  { key: 'rsiBuyMax', label: 'No buy above RSI', type: 'number', min: 1, max: 100, step: 1, hint: 'Skip buys when the RSI is higher (100 = off).' },
  { key: 'rsiExit', label: 'Sell at RSI', type: 'number', min: 0, max: 100, step: 1, hint: 'Sell when the RSI reaches this value (0 = off).' },
  { key: 'exitOnCross', label: 'Sell on the cross down', type: 'bool', hint: 'Off: leave only by the stop, take-profit or trailing stop.' },
];

export const STRATEGY = {
  order: 1,
  label: 'Follow the trend',
  description: 'Buys when the fast moving average crosses above the slow one and the filters agree; sells when it crosses back below.',
  defaults: STRATEGY_DEFAULTS,
  options: OPTIONS,
  signal: crossoverSignal,
  warmup: (p) => warmupCandles(p),
  lines(closes, p) {
    const MA = p.type === 'ema' ? EMA : SMA;
    return { smaFast: lastOf(MA, p.fastPeriod, closes), smaSlow: lastOf(MA, p.slowPeriod, closes), rsi: lastOf(RSI, p.rsiPeriod || 14, closes) };
  },
  lineLabels: (p) => [`${(p.type || 'sma').toUpperCase()} ${p.fastPeriod}`, `${(p.type || 'sma').toUpperCase()} ${p.slowPeriod}`],
};

export default function register(api) {
  api.addStrategy('crossover', STRATEGY);
}
