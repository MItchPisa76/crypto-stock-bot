// The sell-signal reactions, moved here from test/exit_signal.test.js with src/strategy/exitChoice.js
// (the same assertions on the plugin's rules).
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../signals.js';

// the reaction to the strategy's sell signal, as exitAction({ choice, ... }) answered before
const sellAt = ({ choice, ...over }) => decide({ event: 'sell', position: { short: !!over.short }, price: 100, breakEven: 100.5, params: { signalExit: choice, ...(over.tightenPct ? { tightenPct: over.tightenPct } : {}) }, ...over });

test('sell signal: sell, fees (long and short), tighten (long and short), ignore', () => {
  assert.equal(sellAt({ choice: 'sell' }).action, 'sell');
  assert.equal(sellAt({ choice: 'ignore' }).action, 'hold');
  assert.equal(sellAt({ choice: 'fees' }).action, 'hold', 'below the break-even: keep');
  assert.equal(sellAt({ choice: 'fees', breakEven: 99 }).action, 'sell', 'fees covered: sell');
  assert.equal(sellAt({ choice: 'fees', breakEven: null }).action, 'sell', 'unknown break-even: sell');
  assert.equal(sellAt({ choice: 'fees', short: true, breakEven: 99 }).action, 'hold', 'a short above its break-even: keep');
  assert.equal(sellAt({ choice: 'fees', short: true, breakEven: 101 }).action, 'sell');
  assert.equal(sellAt({ choice: 'tighten' }).stop, 99, 'default 1% under the price');
  assert.equal(sellAt({ choice: 'tighten', tightenPct: 2 }).stop, 98);
  assert.equal(sellAt({ choice: 'tighten', short: true }).stop, 101, 'a short: above the price');
});

test('sell signal: the position\'s own choice, else the strategy\'s, else sell', () => {
  const choice = (own, params) => decide({ event: 'sell', position: {}, price: 100, breakEven: 100.5, params, own }).action;
  assert.equal(choice({ signalExit: 'ignore' }, { signalExit: 'sell' }), 'hold');
  assert.equal(choice({}, { signalExit: 'ignore' }), 'hold');
  assert.equal(choice({}, {}), 'sell');
});
