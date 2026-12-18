/**
 * The signals and their options. Every option is added to every strategy (so each strategy, and each asset,
 * has its own default reaction), and a position may override the reactions (REACTION_KEYS) for itself.
 * The keys signalExit and tightenPct are the ones saved before this plugin existed: keep them.
 *
 * Reactions:
 *   sell       sell now
 *   fees       sell only once the gain covers the buy and sell fees
 *   tighten    move the stop to "Tightened stop" % from the price (never back)
 *   breakEven  move the stop to the price where both fees are covered
 *   trail      once the fees are covered, a trailing stop: "Trailing distance" % under the price, moved up at
 *              each candle close (never back); with "Narrow it near the take-profit" the distance shrinks
 *              in proportion as the price goes from the break-even to the take-profit, down to the end distance
 *   ignore / off  nothing happens
 */

const SELL = { value: 'sell', label: 'Sell' };
const FEES = { value: 'fees', label: 'Sell once the fees are covered' };
const TIGHTEN = { value: 'tighten', label: 'Tighten the stop' };
const OFF = { value: 'off', label: 'Off' };

/** What each reaction does, in plain words (the Signals tab). */
export const REACTIONS = Object.freeze([
  { value: 'sell', label: 'Sell', text: 'Sells the position at once.' },
  { value: 'fees', label: 'Sell once the fees are covered', text: 'Sells only when the gain pays the buy and sell fees; until then the position stays.' },
  { value: 'tighten', label: 'Tighten the stop', text: 'Moves the stop to "Tightened stop" % from the price (Sell signal options). A stop only moves closer, never back.' },
  { value: 'breakEven', label: 'Move the stop to where the fees are covered', text: 'Raises the stop to the price where a sale pays both fees, when the price is already past it.' },
  { value: 'trail', label: 'Start a trailing stop', text: 'Once the gain covers the buy and sell fees, the stop follows the price at "Trailing distance" %, moved at each candle close. With "Narrow it near the take-profit" the distance shrinks as the price nears the take-profit, down to "Distance at the take-profit". A stop only moves closer, never back.' },
  { value: 'ignore', label: 'Ignore it / Off', text: 'Nothing happens.' },
]);

/** One entry per signal: its name and description (Settings panel) and its option keys (reaction first). */
export const SIGNAL_LIST = Object.freeze([
  {
    id: 'sell', label: 'Sell signal', keys: ['signalExit', 'tightenPct'],
    description: 'The strategy says sell while the position is open. "Tightened stop" is also the distance used by every "Tighten the stop" below.',
  },
  {
    id: 'buy', label: 'Buy signal while holding', keys: ['buyAgain'],
    description: 'The strategy says buy again while the position is already open. The bot never buys twice; it can lock in the fees instead.',
  },
  {
    id: 'trend', label: 'Trend turns down', keys: ['trendDown', 'trendPct', 'trendMinutes'],
    description: 'The price has fallen more than this % over the last minutes, at a candle close (risen, for a short).',
  },
  {
    id: 'drop', label: 'Sharp drop', keys: ['sharpDrop', 'dropPct', 'dropMinutes'],
    description: 'A fast fall: more than this % within a few minutes, at a candle close (a fast rise, for a short).',
  },
  {
    id: 'overbought', label: 'Overbought', keys: ['overbought', 'obRsi', 'obPeriod'],
    description: 'The RSI is above this level, so a pull-back is likely (below 100 minus it, for a short).',
  },
  {
    id: 'feesCovered', label: 'Profit covers the fees', keys: ['feesTrail', 'feesTrailPct', 'feesTrailNarrow', 'feesTrailEndPct'],
    description: 'The price is past the point where a sale pays the buy and sell fees (below it, for a short). From then on the stop can trail the price, checked at each candle close.',
  },
  {
    id: 'stall', label: 'No progress', keys: ['noProgress', 'stallHours', 'stallPct'],
    description: 'The position has been open this many hours and the price is still within this % of the buy price.',
  },
]);

const PLAIN_OPTIONS = [
  {
    key: 'signalExit', label: 'On a sell signal', type: 'choice',
    choices: [SELL, FEES, TIGHTEN, { value: 'ignore', label: 'Ignore it' }],
    hint: 'What the sell signal does to an open position. The stop-loss, take-profit and trailing stop always stay.',
  },
  { key: 'tightenPct', label: 'Tightened stop', type: 'number', min: 0.1, max: 20, step: 0.1, hint: 'For "Tighten the stop": the stop moves to this % from the price, never back.' },
  {
    key: 'buyAgain', label: 'On a buy signal while holding', type: 'choice',
    choices: [{ value: 'ignore', label: 'Ignore it' }, { value: 'breakEven', label: 'Move the stop to where the fees are covered' }],
    hint: 'Only moves the stop up, and only when the price is already past that level.',
  },
  { key: 'trendDown', label: 'When the trend turns down', type: 'choice', choices: [OFF, TIGHTEN, FEES, SELL], hint: 'Off by default.' },
  { key: 'trendPct', label: 'Trend: fall of', type: 'number', min: 0.1, max: 50, step: 0.1, hint: '% fall that counts as the trend turning.' },
  { key: 'trendMinutes', label: 'Trend: over', type: 'int', min: 1, max: 10080, step: 1, hint: 'Minutes measured back from the candle close.' },
  { key: 'sharpDrop', label: 'On a sharp drop', type: 'choice', choices: [OFF, TIGHTEN, FEES, SELL], hint: 'Off by default.' },
  { key: 'dropPct', label: 'Drop of', type: 'number', min: 0.1, max: 50, step: 0.1, hint: '% fall that counts as sharp.' },
  { key: 'dropMinutes', label: 'Drop: within', type: 'int', min: 1, max: 1440, step: 1, hint: 'Minutes measured back from the candle close.' },
  { key: 'overbought', label: 'When overbought', type: 'choice', choices: [OFF, TIGHTEN, FEES], hint: 'Off by default.' },
  { key: 'obRsi', label: 'Overbought: RSI above', type: 'number', min: 50, max: 99, step: 1, hint: 'Shorts use 100 minus this.' },
  { key: 'obPeriod', label: 'Overbought: RSI period', type: 'int', min: 2, max: 100, step: 1, hint: 'Candles in the RSI.' },
  { key: 'noProgress', label: 'When there is no progress', type: 'choice', choices: [OFF, TIGHTEN, FEES, SELL], hint: 'Off by default.' },
  { key: 'stallHours', label: 'No progress: after', type: 'number', min: 0.5, max: 720, step: 0.5, hint: 'Hours since the position was opened.' },
  {
    key: 'feesTrail', label: 'When the profit covers the fees', type: 'choice', choices: [OFF, { value: 'trail', label: 'Start a trailing stop' }],
    hint: 'Off by default. The stop never moves back, and the stop-loss and take-profit stay.',
  },
  { key: 'feesTrailPct', label: 'Trailing distance', type: 'number', min: 0.1, max: 20, step: 0.1, hint: 'The stop follows the price at this % (above it, for a short).' },
  {
    key: 'feesTrailNarrow', label: 'Narrow it near the take-profit', type: 'bool',
    hint: 'Off by default: the closer the price gets to the take-profit, the closer the stop. The distance shrinks in proportion from the break-even to the take-profit; past the take-profit it stays at the end distance. Without a take-profit it does nothing.',
  },
  { key: 'feesTrailEndPct', label: 'Distance at the take-profit', type: 'number', min: 0.05, max: 20, step: 0.05, hint: 'The trailing distance when the price reaches the take-profit. Never wider than the trailing distance.' },
  { key: 'stallPct', label: 'No progress: within', type: 'number', min: 0.1, max: 20, step: 0.1, hint: '% around the buy price.' },
];

/**
 * Every option tagged with its signal, so the dashboard's options form (core StrategyOptions.jsx) draws them in a
 * "Position signals" panel, one box per signal: section, group = the signal's name, groupHint = its description.
 */
export const OPTIONS = Object.freeze(PLAIN_OPTIONS.map((o) => {
  const sig = SIGNAL_LIST.find((x) => x.keys.includes(o.key));
  return Object.freeze({ ...o, section: 'Position signals', group: sig.label, groupHint: sig.description });
}));

export const DEFAULTS = Object.freeze({
  signalExit: 'sell', tightenPct: 1,
  buyAgain: 'ignore',
  trendDown: 'off', trendPct: 2, trendMinutes: 60,
  sharpDrop: 'off', dropPct: 3, dropMinutes: 15,
  overbought: 'off', obRsi: 75, obPeriod: 14,
  noProgress: 'off', stallHours: 24, stallPct: 1,
  feesTrail: 'off', feesTrailPct: 1, feesTrailNarrow: false, feesTrailEndPct: 0.3,
});

/** The options a position may set for itself: the reactions (the thresholds stay the strategy's). */
export const REACTION_KEYS = Object.freeze(['signalExit', 'buyAgain', 'trendDown', 'sharpDrop', 'overbought', 'noProgress', 'feesTrail']);
