import { biasSignal, BIAS_DEFAULTS } from './bias.js';

export const OPTIONS = [
  { key: 'biasMode', label: 'Window by', type: 'choice', choices: [{ value: 'hour', label: 'Hour of the day' }, { value: 'week', label: 'Weekday and hour' }, { value: 'monthDay', label: 'Trading day of the month' }], hint: 'In the market\'s own time: crypto in UTC, stocks in the exchange\'s time.' },
  { key: 'biasSide', label: 'Direction', type: 'choice', choices: [{ value: 'long', label: 'Long (buy)' }, { value: 'short', label: 'Short (sell first)' }], hint: 'Short trades only where the short plugin (trade-cfd) allows it, in paper trading.' },
  { key: 'biasStartDay', label: 'Start weekday', type: 'int', min: 1, max: 7, hint: '1 = Monday … 7 = Sunday (weekday and hour only).' },
  { key: 'biasStartHour', label: 'Start hour', type: 'int', min: 0, max: 23, hint: 'Enters when a candle closes in this hour (pick an hour a candle closes at).' },
  { key: 'biasEndDay', label: 'End weekday', type: 'int', min: 1, max: 7, hint: '1 = Monday … 7 = Sunday (weekday and hour only).' },
  { key: 'biasEndHour', label: 'End hour', type: 'int', min: 0, max: 23, hint: 'Always leaves when a candle closes in this hour or later (out of the window).' },
  { key: 'biasStartTday', label: 'Start trading day', type: 'int', min: 1, max: 23, hint: 'Trading day of the month (1 = the first): enters on that day.' },
  { key: 'biasEndTday', label: 'End trading day', type: 'int', min: 1, max: 23, hint: 'Leaves on that trading day.' },
  { key: 'biasMaxHours', label: 'Longest hold (hours)', type: 'number', min: 0, max: 2000, step: 1, hint: '0 = only the window end. Leaves earlier once a position is this old.' },
];

export const STRATEGY = {
  order: 6,
  label: 'Bias window',
  description: 'Trades a time window that tends to move one way (an hour, a weekday and hour, or days of the month): in when it starts, always out when it ends. Check it on the Bias chart first.',
  defaults: BIAS_DEFAULTS,
  options: OPTIONS,
  signal: biasSignal,
  finalExit: true, // the window end always sells, whatever the "On a sell signal" reaction says
  warmup: () => 2,
  lines: () => ({ smaFast: null, smaSlow: null, rsi: null }),
  lineLabels: () => [],
};

export default function register(api) {
  api.addStrategy('bias', STRATEGY);
}
