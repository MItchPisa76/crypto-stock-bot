import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SLOW_AFTER_S, waitingText } from '../client/src/waiting.js';

test('waiting note: short at first, then the seconds and why it can take long', () => {
  assert.equal(waitingText('the list of assets', 'eToro', 1), 'Waiting for the list of assets from eToro…');
  const slow = waitingText('the list of assets', 'eToro', SLOW_AFTER_S + 7.6);
  assert.match(slow, /^Waiting for the list of assets from eToro: 12 s so far\./);
  assert.match(slow, /up to a minute/);
  assert.equal(waitingText('the latest price', '', 0), 'Waiting for the latest price from the server…');
  assert.equal(waitingText('x', 'Y', NaN), 'Waiting for x from Y…');
});
