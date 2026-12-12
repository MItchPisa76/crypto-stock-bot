import { SMA, EMA, RSI } from 'technicalindicators';
import { lastOf } from '../../strategy/tools.js';
import { squeezeSignal, DEFAULTS } from './squeeze.js';

/** What people can change on the Strategies tab. */
export const OPTIONS = [
  { key: 'sqPeriod', label: 'Band period', type: 'int', min: 5, max: 200, hint: 'Candles in the Bollinger bands.' },
  { key: 'sqWidth', label: 'Band width', type: 'number', min: 0.5, max: 4, step: 0.1, hint: 'Standard deviations above and below the average.' },
  { key: 'sqHistory', label: 'Compare the width with', type: 'int', min: 20, max: 1000, hint: 'Candles of band width the squeeze is judged against.' },
  { key: 'sqQuiet', label: 'Squeeze under (% of usual width)', type: 'number', min: 10, max: 95, step: 5, hint: 'A squeeze is a band width under this % of its usual (median) width in that history.' },
  { key: 'sqRecent', label: 'Squeeze at most', type: 'int', min: 1, max: 50, hint: 'Candles ago; an older squeeze no longer counts.' },
  { key: 'sqTrend', label: 'Trend average', type: 'int', min: 0, max: 500, hint: 'EMA: buy only above it, sell only below it; 0 = no trend filter.' },
];

export const STRATEGY = {
  order: 5,
  label: 'Squeeze breakout',
  description: 'Waits for a quiet market (narrow Bollinger bands), then trades the first close outside the bands with the trend. Made with oil in mind; mirrored for shorts.',
  defaults: DEFAULTS,
  options: OPTIONS,
  signal: squeezeSignal,
  warmup: (p) => Math.max(p.sqPeriod + p.sqHistory, p.sqTrend + 1),
  lines: (closes, p) => ({ smaFast: lastOf(SMA, p.sqPeriod, closes), smaSlow: p.sqTrend > 0 ? lastOf(EMA, p.sqTrend, closes) : null, rsi: lastOf(RSI, 14, closes) }),
  lineLabels: (p) => [`SMA ${p.sqPeriod} (band middle)`, p.sqTrend > 0 ? `EMA ${p.sqTrend} trend` : 'no trend filter'],
};

// Only api.addStrategy here: the backtester loads strategy plugins without the rest of the plugin API.
export default function register(api) {
  api.addStrategy('squeeze', STRATEGY);
}
