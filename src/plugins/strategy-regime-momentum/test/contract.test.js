import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStrategyContract } from '../../../strategy/contract.js';
import register, { STRATEGY } from '../index.js';

test('strategy-regime-momentum follows the strategy rules and registers as "regime-momentum"', () => {
  const { signals } = checkStrategyContract('regime-momentum', STRATEGY);
  assert.ok(signals.includes('buy') && signals.includes('sell'), 'buys and sells on the sample prices');
  const added = [];
  register({ addStrategy: (id, def) => added.push([id, def]) });
  assert.deepEqual(added, [['regime-momentum', STRATEGY]]);
});
