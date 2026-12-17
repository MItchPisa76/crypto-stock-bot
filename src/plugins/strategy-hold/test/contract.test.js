import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStrategyContract } from '../../../strategy/contract.js';
import register, { STRATEGY } from '../index.js';

test('strategy-hold follows the strategy rules and registers as "hold"', () => {
  const { signals } = checkStrategyContract('hold', STRATEGY);
  assert.deepEqual(signals.sort(), ['buy', 'hold'], 'buys and holds, never sells');
  const added = [];
  register({ addStrategy: (id, def) => added.push([id, def]) });
  assert.deepEqual(added, [['hold', STRATEGY]]);
});
