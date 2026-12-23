import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recap, envLines } from '../ui/text.js';

test('recap and terminal lines', () => {
  assert.equal(recap({ status: {} }), null);
  assert.match(recap({ status: { aiResearch: { hasKey: false } } }), /No AI key/);
  assert.match(recap({ status: { aiResearch: { hasKey: true, createdAt: 1, lastUsedAt: null } } }), /not used/);
  assert.deepEqual(envLines('https://b.com', ''), ['BOT_URL=https://b.com', 'BOT_AI_KEY=<your AI key>']);
});
