// The gateway's own Google sign-in (google.js) through the real gateway, with a fake Google token address.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { GoogleSignIn, checkIdToken, safeBack, AUTH_URL, TOKEN_URL, CALLBACK_PATH } from '../google.js';
import { makeGateway } from '../gateway.js';
import { forward } from '../proxy.js';
import { AccountBook } from '../book.js';

const NOW = 1_800_000_000_000;
const CLIENT = 'client-1.apps.googleusercontent.com';
const idToken = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const good = (nonce) => ({ iss: 'https://accounts.google.com', aud: CLIENT, exp: NOW / 1000 + 3600, nonce, email: 'A@x.com', email_verified: true });

test('safeBack: only a path on this site', () => {
  assert.equal(safeBack('/api/x?y=1'), '/api/x?y=1');
  for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', '', null]) assert.equal(safeBack(bad), '/');
});

test('checkIdToken: issuer, audience, expiry, nonce and a verified email', () => {
  assert.equal(checkIdToken(idToken(good('n')), { clientId: CLIENT, nonce: 'n', now: NOW }).email, 'A@x.com');
  const bad = (change, why) => assert.throws(() => checkIdToken(idToken({ ...good('n'), ...change }), { clientId: CLIENT, nonce: 'n', now: NOW }), why);
  bad({ iss: 'https://evil.com' }, /not from Google/);
  bad({ aud: 'other' }, /another application/);
  bad({ exp: NOW / 1000 - 1 }, /expired/);
  bad({ nonce: 'other' }, /nonce/);
  bad({ email_verified: false }, /not verified/);
  assert.throws(() => checkIdToken('nope', { clientId: CLIENT, nonce: 'n', now: NOW }), /no ID token/);
});

// A fake account bot, a fake Google, and the gateway with Google sign-in in front.
const seen = [];
const made = []; // accounts registered
const bot = http.createServer((req, res) => { seen.push(req.headers); res.end('dashboard'); });
await new Promise((r) => bot.listen(0, '127.0.0.1', r));
const book = new AccountBook({
  accounts: [{ email: 'a@x.com', id: 'a', port: bot.address().port, allowed: true }],
  rule: { deny: ['blocked@x.com'] }, firstPort: 1, max: 5, save: () => {}, start: (a) => { made.push(a.email); a.port = bot.address().port; },
});
const PUBLIC = 'https://bot.example.com';
let googleSays = null; // what the fake token address answers
const asked = [];
const fakeFetch = async (url, init) => {
  asked.push({ url, body: new URLSearchParams(init.body) });
  return { ok: !googleSays.error, status: googleSays.error ? 400 : 200, json: async () => googleSays };
};
const auth = new GoogleSignIn({ clientId: CLIENT, clientSecret: 'shh', publicUrl: PUBLIC, secret: 'k', register: (email) => book.find(email), fetch: fakeFetch, now: () => NOW });
const gateway = http.createServer(makeGateway({ auth, book, publicUrl: PUBLIC, max: 5, forward }));
await new Promise((r) => gateway.listen(0, '127.0.0.1', r));
const GW = `http://127.0.0.1:${gateway.address().port}`;
after(() => { bot.close(); gateway.close(); });
const get = (p, headers = {}) => fetch(`${GW}${p}`, { redirect: 'manual', headers });
const cookieOf = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ');

/** Login -> Google -> callback with Google answering `claims`; returns the callback's answer. */
async function signIn(claimsFor, back = '/', register = false) {
  const login = await get(`/auth/google/login?back=${encodeURIComponent(back)}${register ? '&register=1' : ''}`);
  assert.equal(login.status, 302);
  const to = new URL(login.headers.get('location'));
  assert.equal(`${to.origin}${to.pathname}`, AUTH_URL);
  assert.equal(to.searchParams.get('redirect_uri'), `${PUBLIC}${CALLBACK_PATH}`);
  assert.equal(to.searchParams.get('scope'), 'openid email');
  googleSays = { id_token: idToken(claimsFor(to.searchParams.get('nonce'))) };
  return get(`${CALLBACK_PATH}?code=c1&state=${to.searchParams.get('state')}`, { cookie: cookieOf(login) });
}

test('not signed in: a page goes to the sign-in page (Sign in / Register a new account), an API call gets 401; nothing reaches a bot', async () => {
  const page = await get('/portfolio?x=1', { accept: 'text/html' });
  assert.equal(page.status, 302);
  assert.equal(page.headers.get('location'), '/auth/sign-in?back=%2Fportfolio%3Fx%3D1');
  const signIn = await (await get(page.headers.get('location'))).text();
  assert.match(signIn, /href="\/auth\/google\/login\?back=%2Fportfolio%3Fx%3D1">Sign in with Google/);
  assert.match(signIn, /href="\/auth\/google\/login\?back=%2Fportfolio%3Fx%3D1&#38;register=1">Register a new account/);
  const api = await get('/api/status');
  assert.equal(api.status, 401);
  assert.equal(seen.length, 0);
});

test('signed in with Google: back where it started, the session reaches the bot without the cookie', async () => {
  const done = await signIn(good, '/portfolio');
  assert.equal(done.status, 302);
  assert.equal(done.headers.get('location'), '/portfolio');
  assert.equal(asked.at(-1).url, TOKEN_URL);
  assert.equal(asked.at(-1).body.get('client_secret'), 'shh');
  assert.equal(asked.at(-1).body.get('code'), 'c1');
  const session = done.headers.getSetCookie().find((c) => c.startsWith('bot_session='));
  assert.match(session, /HttpOnly; SameSite=Lax; Max-Age=604800; Secure/);
  const page = await get('/', { cookie: `${session.split(';')[0]}; theme=dark` });
  assert.equal(await page.text(), 'dashboard');
  assert.equal(seen.at(-1).cookie, 'theme=dark'); // the bot never sees the gateway's session
});

test('a callback that did not start here, a bad ID token, a Google error: refused, no session', async () => {
  const stray = await get(`${CALLBACK_PATH}?code=c&state=made-up`);
  assert.equal(stray.status, 403);
  const wrong = await signIn((nonce) => ({ ...good(nonce), aud: 'someone-else' }));
  assert.equal(wrong.status, 403);
  assert.match(await wrong.text(), /another application/);
  assert.ok(!wrong.headers.getSetCookie().some((c) => c.startsWith('bot_session=') && !c.startsWith('bot_session=;')));
  const cancelled = await get(`${CALLBACK_PATH}?error=<b>access_denied</b>`);
  assert.match(await cancelled.text(), /&#60;b&#62;access_denied/); // shown as text, never as HTML
});

test('a blocked email signs in with Google but reaches no bot; sign out clears the session', async () => {
  const done = await signIn((nonce) => ({ ...good(nonce), email: 'blocked@x.com' }));
  const cookie = done.headers.getSetCookie()[0].split(';')[0];
  const before = seen.length;
  const refused = await get('/', { cookie });
  assert.equal(refused.status, 403);
  assert.equal(seen.length, before);
  const out = await get('/auth/sign-out', { cookie });
  assert.match(out.headers.getSetCookie()[0], /^bot_session=; .*Max-Age=0/);
});

test('Sign in with an email that has no account: the Register page; Register a new account through Google makes it at once', async () => {
  const plain = await signIn((nonce) => ({ ...good(nonce), email: 'new@x.com' }));
  const cookie = plain.headers.getSetCookie()[0].split(';')[0];
  const page = await get('/', { cookie, accept: 'text/html' });
  assert.match(await page.text(), /no account for <b>new@x\.com<\/b>.*href="\/auth\/sign-out">Use another Google account/s);
  assert.deepEqual(made, []);
  const reg = await signIn((nonce) => ({ ...good(nonce), email: 'fresh@x.com' }), '/', true);
  assert.equal(reg.status, 302);
  assert.deepEqual(made, ['fresh@x.com']);
  const blocked = await signIn((nonce) => ({ ...good(nonce), email: 'blocked@x.com' }), '/', true);
  assert.equal(blocked.status, 403);
  assert.deepEqual(made, ['fresh@x.com']);
});

test('Cancel account with Google sign-in: the account is gone and the session cookie is cleared', async () => {
  const done = await signIn((nonce) => ({ ...good(nonce), email: 'fresh@x.com' }));
  const cookie = done.headers.getSetCookie()[0].split(';')[0];
  const res = await fetch(`${GW}/auth/cancel`, { method: 'POST', body: 'confirm=fresh%40x.com', headers: { cookie, origin: PUBLIC, 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(res.status, 200);
  assert.match(res.headers.getSetCookie()[0], /^bot_session=; .*Max-Age=0/);
  assert.match(await res.text(), /Account cancelled.*href="\/auth\/sign-out"/s);
  assert.equal(book.look('fresh@x.com').missing, true);
});

test('the sign-in page shows Public access (paper only) only when the gateway turns it on', async () => {
  assert.doesNotMatch(await (await get('/auth/sign-in')).text(), /Public access/);
  const withPublic = new GoogleSignIn({ clientId: CLIENT, clientSecret: 'shh', publicUrl: PUBLIC, secret: 'k', publicAccess: true, fetch: fakeFetch, now: () => NOW });
  let page = '';
  const res = { writeHead() {}, end(text) { page = text; } };
  await withPublic.routes({ method: 'GET', url: '/auth/sign-in', headers: {} }, res);
  assert.match(page, /action="\/auth\/public"/);
  assert.match(page, /Public access \(paper only\)/);
});
