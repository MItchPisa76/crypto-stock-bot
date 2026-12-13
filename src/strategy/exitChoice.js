/**
 * What a strategy's sell signal does to an open position: an option of every strategy (added to each one's
 * option list by registry.js), so it is set per strategy and per asset on the Strategies tab and is backtested
 * with the strategy. Used the same way by the live bot (paper and real money, src/trader.js) and the backtester.
 *
 *   sell     sell on the signal (the behaviour before this option)
 *   fees     sell only once the gain covers the buy and sell fees; below that, stops and target decide
 *   tighten  keep the position and move its stop to tightenPct % from the price (never back)
 *   ignore   keep it: only the stop-loss, take-profit and trailing stop close it
 * A short is mirrored (its fees are covered below the break-even; its stop tightens down from above).
 */
export const EXIT_CHOICES = ['sell', 'fees', 'tighten', 'ignore'];

export const EXIT_DEFAULTS = Object.freeze({ signalExit: 'sell', tightenPct: 1 });

export const EXIT_OPTIONS = Object.freeze([
  {
    key: 'signalExit', label: 'On a sell signal', type: 'choice',
    choices: [
      { value: 'sell', label: 'Sell' },
      { value: 'fees', label: 'Sell once the fees are covered' },
      { value: 'tighten', label: 'Tighten the stop' },
      { value: 'ignore', label: 'Ignore it' },
    ],
    hint: 'What the sell signal does to an open position. The stop-loss, take-profit and trailing stop always stay.',
  },
  { key: 'tightenPct', label: 'Tightened stop', type: 'number', min: 0.1, max: 20, step: 0.1, hint: 'For "Tighten the stop": the stop moves to this % from the price, never back.' },
]);

/** The choice for one position: its own (Open a position form), else the strategy's. */
export const exitChoiceOf = (own, strategyParams = {}) =>
  (EXIT_CHOICES.includes(own) ? own : EXIT_CHOICES.includes(strategyParams.signalExit) ? strategyParams.signalExit : 'sell');

/**
 * The answer for one sell signal: { action: 'sell' } | { action: 'hold', reason } | { action: 'stop', stop, reason }.
 * @param price      the price the signal came at
 * @param breakEven  where the gain covers both fees (null when unknown: 'fees' then sells)
 */
export function exitAction({ choice, tightenPct = EXIT_DEFAULTS.tightenPct, price, short = false, breakEven = null }) {
  if (choice === 'ignore') return { action: 'hold', reason: 'sell signals are ignored' };
  if (choice === 'tighten') {
    const pct = (tightenPct > 0 ? tightenPct : EXIT_DEFAULTS.tightenPct) / 100;
    return { action: 'stop', stop: price * (short ? 1 + pct : 1 - pct), reason: `stop tightened to ${(pct * 100).toFixed(2)}% from the price` };
  }
  if (choice === 'fees' && breakEven > 0) {
    const covered = short ? price <= breakEven : price >= breakEven;
    if (!covered) return { action: 'hold', reason: `fees not covered yet (at ${breakEven.toPrecision(6)})` };
  }
  return { action: 'sell' };
}
