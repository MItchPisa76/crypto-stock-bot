import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStrategyContract } from '../../../strategy/contract.js';
import register, { STRATEGY } from '../index.js';

test('strategy-breakout follows the strategy rules and registers as "breakout"', () => {
  const { signals } = checkStrategyContract('breakout', STRATEGY);
  assert.ok(signals.includes('buy') && signals.includes('sell'), 'buys and sells on the sample prices');
  const added = [];
  register({ addStrategy: (id, def) => added.push([id, def]) });
  assert.deepEqual(added, [['breakout', STRATEGY]]);
});
