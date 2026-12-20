import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutSession } from '../proxy.js';

test('withoutSession: the gateway\'s session cookie never goes on to a bot', () => {
  assert.equal(withoutSession('bot_session=abc; theme=dark;x=1'), 'theme=dark; x=1');
  assert.equal(withoutSession('bot_session=abc'), '');
  assert.equal(withoutSession(undefined), '');
  assert.equal(withoutSession('my_bot_session=1'), 'my_bot_session=1');
  assert.equal(withoutSession('bot_guest=g1; theme=dark; bot_session=s'), 'theme=dark'); // public access cookie too
});
