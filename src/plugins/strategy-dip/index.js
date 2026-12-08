import { SMA, EMA, RSI } from 'technicalindicators';
import { lastOf } from '../../strategy/tools.js';
import { dipSignal, DIP_DEFAULTS } from './dip.js';

export const OPTIONS = [
  { key: 'dipTrend', label: 'Trend average', type: 'int', min: 2, max: 500, hint: 'Only buy above the EMA of this many candles.' },
  { key: 'dipRsiPeriod', label: 'RSI period', type: 'int', min: 2, max: 50, hint: 'Candles in the RSI; short = reacts to one or two sharp candles.' },
  { key: 'dipBuyBelow', label: 'Buy below RSI', type: 'number', min: 0, max: 100, step: 1, hint: 'Buy when the RSI is this low.' },
  { key: 'dipSellAbove', label: 'Sell above RSI', type: 'number', min: 0, max: 100, step: 1, hint: 'Sell when the RSI is this high.' },
  { key: 'dipExitPeriod', label: 'Sell above the average of', type: 'int', min: 2, max: 200, hint: 'Candles: also sell when the close is above their simple average.' },
];

export const STRATEGY = {
  order: 3,
  label: 'Buy dips',
  description: 'In an uptrend, buys a sharp drop and sells the bounce.',
  defaults: DIP_DEFAULTS,
  options: OPTIONS,
  signal: dipSignal,
  warmup: (p) => Math.max(p.dipTrend + 1, p.dipExitPeriod + 1, p.dipRsiPeriod + 2),
  lines: (closes, p) => ({ smaFast: lastOf(SMA, p.dipExitPeriod, closes), smaSlow: lastOf(EMA, p.dipTrend, closes), rsi: lastOf(RSI, p.dipRsiPeriod, closes) }),
  lineLabels: (p) => [`SMA ${p.dipExitPeriod}`, `EMA ${p.dipTrend} trend`],
};

export default function register(api) {
  api.addStrategy('dip', STRATEGY);
}
