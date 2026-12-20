import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountOf, signOutOf, SIGN_OUT_URL } from '../ui/account.js';
import register, { accountInfo } from '../index.js';
import { infoRows, confirmed, CANCEL_PATH } from '../ui/accountText.js';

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
    assert.deepEqual(inside.got.panels, ['top-bar', 'settings-section', 'app']);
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

test('signOutOf: the gateway\'s own address when the status gives one (a path here only), else Cloudflare\'s', () => {
  assert.equal(signOutOf({ account: { email: 'a@x.com', signOut: '/auth/sign-out' } }), '/auth/sign-out');
  assert.equal(signOutOf({ account: { email: 'a@x.com' } }), SIGN_OUT_URL);
  assert.equal(signOutOf({ account: { signOut: '//evil.com' } }), SIGN_OUT_URL);
  assert.equal(signOutOf(null), SIGN_OUT_URL);
});

test('register: the status carries the sign-out address when the gateway gives one', () => {
  const before = { ...process.env };
  try {
    process.env.ACCOUNT_EMAIL = 'a@x.com';
    process.env.ACCOUNT_SIGN_OUT = '/auth/sign-out';
    const api = fakeApi();
    register(api);
    assert.deepEqual(api.got.status.account(), { email: 'a@x.com', signOut: '/auth/sign-out' });
  } finally {
    for (const k of ['ACCOUNT_EMAIL', 'ACCOUNT_SIGN_OUT']) if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k];
  }
});

test('accountInfo: email, sign-in, real money and the account folder inside an account bot; only email null outside', () => {
  assert.deepEqual(accountInfo({}), { email: null });
  const info = accountInfo({ ACCOUNT_EMAIL: 'a@x.com', ACCOUNT_SIGN_OUT: '/auth/sign-out', LIVE_TRADING: 'false' });
  assert.equal(info.email, 'a@x.com');
  assert.equal(info.signIn, 'google');
  assert.equal(info.realMoney, false);
  assert.equal(typeof info.folder, 'string');
  assert.equal(accountInfo({ ACCOUNT_EMAIL: 'a@x.com', LIVE_TRADING: 'true' }).signIn, 'cloudflare');
  assert.equal(accountInfo({ ACCOUNT_EMAIL: 'a@x.com', LIVE_TRADING: 'true' }).realMoney, true);
});

test('infoRows and confirmed: the Settings tab panel\'s words and its typed check', () => {
  assert.deepEqual(infoRows({ email: null }), []);
  const rows = infoRows({ email: 'a@x.com', signIn: 'google', realMoney: false, folder: '/srv/accounts/a-x-com' });
  assert.deepEqual(rows.map((r) => r[0]), ['Email', 'Sign-in', 'Real money', 'Files on the server']);
  assert.equal(CANCEL_PATH, '/auth/cancel');
  assert.equal(confirmed(' A@X.com ', 'a@x.com'), true);
  assert.equal(confirmed('a@x.co', 'a@x.com'), false);
  assert.equal(confirmed('', null), false);
});

test('a public bot (ACCOUNT_GUEST): status account = { guest, signOut }, no email; accountInfo says paper only', () => {
  const before = { ...process.env };
  try {
    delete process.env.ACCOUNT_EMAIL;
    process.env.ACCOUNT_GUEST = 'true';
    process.env.ACCOUNT_SIGN_OUT = '/auth/public/end';
    const api = fakeApi();
    register(api);
    assert.deepEqual(api.got.status.account(), { guest: true, signOut: '/auth/public/end' });
    assert.equal(accountOf({ account: api.got.status.account() }), null);
    assert.equal(signOutOf({ account: api.got.status.account() }), '/auth/public/end');
    assert.deepEqual(accountInfo({ ACCOUNT_GUEST: 'true', ACCOUNT_EMAIL: 'a@x.com', LIVE_TRADING: 'true' }), { email: null, guest: true, realMoney: false });
  } finally {
    for (const k of ['ACCOUNT_EMAIL', 'ACCOUNT_GUEST', 'ACCOUNT_SIGN_OUT']) if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k];
  }
});
