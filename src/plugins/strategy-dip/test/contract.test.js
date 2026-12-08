import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStrategyContract } from '../../../strategy/contract.js';
import register, { STRATEGY } from '../index.js';

test('strategy-dip follows the strategy rules and registers as "dip"', () => {
  const { signals } = checkStrategyContract('dip', STRATEGY);
  assert.ok(signals.includes('buy') && signals.includes('sell'), 'buys and sells on the sample prices');
  const added = [];
  register({ addStrategy: (id, def) => added.push([id, def]) });
  assert.deepEqual(added, [['dip', STRATEGY]]);
});
