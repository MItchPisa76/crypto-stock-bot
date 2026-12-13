import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sinceText } from '../client/src/format.js';

const MIN = 60_000;

test('uptime next to the version: short words for how long the bot has run', () => {
  assert.equal(sinceText(30_000), 'under a minute');
  assert.equal(sinceText(-5), 'under a minute', 'a clock a little ahead is not negative');
  assert.equal(sinceText(12 * MIN), '12 min');
  assert.equal(sinceText(192 * MIN), '3 h 12 min');
  assert.equal(sinceText(25 * 60 * MIN), '1 day 1 h');
  assert.equal(sinceText(52 * 60 * MIN), '2 days 4 h');
});
