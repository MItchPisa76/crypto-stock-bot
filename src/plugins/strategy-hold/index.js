import { holdSignal } from './hold.js';

export const STRATEGY = {
  order: 7,
  label: 'Buy and hold',
  description: 'Buys when there is no position and never sells on a signal; only the stop-loss, take-profit and risk limits close it.',
  defaults: {},
  options: [], // nothing to tune: the stops and targets are the risk settings every strategy shares
  signal: holdSignal,
  warmup: () => 1,
  lines: () => ({ smaFast: null, smaSlow: null, rsi: null }),
  lineLabels: () => [],
};

export default function register(api) {
  api.addStrategy('hold', STRATEGY);
}
