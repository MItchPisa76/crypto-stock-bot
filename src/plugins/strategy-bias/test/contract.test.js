import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStrategyContract } from '../../../strategy/contract.js';
import register, { STRATEGY } from '../index.js';

test('strategy-bias follows the strategy rules and registers as "bias"', () => {
  const { signals } = checkStrategyContract('bias', STRATEGY);
  assert.deepEqual(signals, ['hold'], 'without a candle time it never trades');
  const added = [];
  register({ addStrategy: (id, def) => added.push([id, def]) });
  assert.deepEqual(added, [['bias', STRATEGY]]);
});
