import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountOf, SIGN_OUT_URL } from '../ui/account.js';
import register from '../index.js';

test('accountOf: the email from the status, else null', () => {
  assert.equal(accountOf({ account: { email: 'a@x.com' } }), 'a@x.com');
  assert.equal(accountOf({}), null);
  assert.equal(accountOf(null), null);
  assert.equal(accountOf({ account: { email: 3 } }), null);
});

test('sign out goes to Cloudflare Access on the same domain', () => {
  assert.equal(SIGN_OUT_URL, '/cdn-cgi/access/logout');
});

function fakeApi() {
  const got = { panels: [], status: {}, routes: {} };
  return {
    got,
    panel: (p) => got.panels.push(p.id),
    status: (key, fn) => { got.status[key] = fn; },
    route: (method, path, handler) => { got.routes[`${method} ${path}`] = handler; },
  };
}

test('register: inside an account bot the status carries the email; without the gateway nothing is added', () => {
  const before = process.env.ACCOUNT_EMAIL;
  try {
    process.env.ACCOUNT_EMAIL = 'a@x.com';
    const inside = fakeApi();
    register(inside);
    assert.deepEqual(inside.got.panels, ['top-bar']);
    assert.deepEqual(inside.got.status.account(), { email: 'a@x.com' });
    delete process.env.ACCOUNT_EMAIL;
    const plain = fakeApi();
    register(plain);
    assert.deepEqual(Object.keys(plain.got.status), []);
    let answer;
    plain.got.routes['get /account']({}, { json: (v) => { answer = v; } });
    assert.deepEqual(answer, { email: null });
  } finally {
    if (before === undefined) delete process.env.ACCOUNT_EMAIL; else process.env.ACCOUNT_EMAIL = before;
  }
});
