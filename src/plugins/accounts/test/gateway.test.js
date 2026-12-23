import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { makeGateway } from '../gateway.js';
import { forward } from '../proxy.js';
import { AccountBook } from '../book.js';

// A fake account bot that echoes what reached it, plus a live-updates (SSE) path.
const seen = [];
const bot = http.createServer((req, res) => {
  seen.push({ method: req.method, url: req.url, headers: req.headers });
  if (req.url === '/api/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: first\n\n'); // stays open, like the dashboard's live updates
    return;
  }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => { res.writeHead(201, { 'content-type': 'application/json' }); res.end(JSON.stringify({ body })); });
});
await new Promise((r) => bot.listen(0, '127.0.0.1', r));
const BOT_PORT = bot.address().port;

const ACCOUNTS = [
  { email: 'a@x.com', id: 'a', port: BOT_PORT, allowed: true },
  { email: 'blocked@x.com', id: 'blocked', port: BOT_PORT, allowed: false },
  { email: 'down@x.com', id: 'down', port: 1, allowed: true }, // nothing listens there
];
const started = [];
const book = new AccountBook({
  accounts: ACCOUNTS, rule: { deny: ['blocked@x.com', 'evil@x.com'] }, firstPort: 1, max: 3,
  save: () => {}, start: (a) => { started.push(a.email); a.port = 1; },
});
const PUBLIC = 'https://bot.example.com';
const verify = async (token) => {
  if (!token) throw new Error('no sign-in token');
  return { email: token }; // the test's "token" is the email; access.test.js checks real tokens
};
const gateway = http.createServer(makeGateway({ verify, book, publicUrl: PUBLIC, max: 3, forward }));
await new Promise((r) => gateway.listen(0, '127.0.0.1', r));
const GW = `http://127.0.0.1:${gateway.address().port}`;
after(() => { bot.close(); gateway.close(); });

const call = (path, { token, ...init } = {}) => fetch(`${GW}${path}`, { ...init, headers: { ...(token ? { 'cf-access-jwt-assertion': token } : {}), ...(init.headers || {}) } });

test('no sign-in, or a blocked email (saved or new): refused, nothing reaches a bot', async () => {
  const before = seen.length;
  const none = await call('/api/status');
  assert.equal(none.status, 403);
  assert.match(await none.text(), /Not signed in .*https:\/\/bot\.example\.com/);
  for (const token of ['blocked@x.com', 'evil@x.com']) {
    const res = await call('/', { token });
    assert.equal(res.status, 403);
    assert.match(await res.text(), /cannot use this bot/);
  }
  assert.equal(seen.length, before);
  assert.deepEqual(started, []);
});

test('a new email sees Register a new account; only the button (a POST from this site) makes the account; then no room past the cap', async () => {
  const res = await call('/portfolio', { token: 'new@x.com', headers: { accept: 'text/html' } });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /There is no account for <b>new@x\.com<\/b> yet/);
  assert.match(html, /<form method="post" action="\/auth\/register"><input type="hidden" name="back" value="\/portfolio">/);
  assert.match(html, /href="\/cdn-cgi\/access\/logout">Use another Google account/);
  const api = await call('/api/status', { token: 'new@x.com' });
  assert.equal(api.status, 403);
  assert.match(await api.text(), /no account for new@x\.com yet/);
  assert.deepEqual(started, []); // looking never makes an account
  const forged = await call('/auth/register', { token: 'new@x.com', method: 'POST', body: 'back=/' }); // no Origin
  assert.equal(forged.status, 403);
  const other = await call('/auth/register', { token: 'new@x.com', method: 'POST', body: 'back=/', headers: { origin: 'https://evil.example' } });
  assert.equal(other.status, 403);
  assert.deepEqual(started, []);
  const made = await call('/auth/register', { token: 'new@x.com', method: 'POST', redirect: 'manual', body: 'back=%2Fportfolio', headers: { origin: PUBLIC, 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(made.status, 303);
  assert.equal(made.headers.get('location'), '/portfolio');
  assert.deepEqual(started, ['new@x.com']);
  const away = await call('/auth/register', { token: 'new@x.com', method: 'POST', redirect: 'manual', body: 'back=//evil.com', headers: { origin: PUBLIC } });
  assert.equal(away.headers.get('location'), '/'); // never back to another site
  assert.deepEqual(started, ['new@x.com']); // registering twice starts nothing more
  const full = await call('/', { token: 'other@x.com' });
  assert.equal(full.status, 503);
  assert.match(await full.text(), /no room for another account \(3 at most\)/);
});

test('a signed-in account reaches its bot: body passed, Origin made the bot\'s own, token not passed on', async () => {
  const res = await call('/api/settings?x=1', { token: 'a@x.com', method: 'POST', body: '{"a":1}', headers: { 'content-type': 'application/json', origin: PUBLIC, 'x-auth-token': 'own-password' } });
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { body: '{"a":1}' });
  const got = seen.at(-1);
  assert.equal(got.url, '/api/settings?x=1');
  assert.equal(got.headers.origin, `http://localhost:${BOT_PORT}`);
  assert.equal(got.headers.host, `127.0.0.1:${BOT_PORT}`);
  assert.equal(got.headers['x-auth-token'], 'own-password'); // the account's own dashboard password still applies
  assert.equal(got.headers['cf-access-jwt-assertion'], undefined);
});

test('a request from another website is refused', async () => {
  const res = await call('/api/panic', { token: 'a@x.com', method: 'POST', headers: { origin: 'https://evil.example' } });
  assert.equal(res.status, 403);
  assert.match(await res.text(), /another website/);
});

test('live updates stream through without waiting for the end', async () => {
  const res = await call('/api/stream', { token: 'a@x.com' });
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const reader = res.body.getReader();
  const { value } = await reader.read();
  assert.equal(Buffer.from(value).toString(), 'data: first\n\n');
  await reader.cancel();
});

test('a bot that is not running yet: 502 with a page that reloads itself', async () => {
  const res = await call('/', { token: 'down@x.com' });
  assert.equal(res.status, 502);
  const text = await res.text();
  assert.match(text, /starting/);
  assert.match(text, /http-equiv="refresh"/);
});

test('Cancel account: only from this site with the email typed again; then the account is gone (Register again starts a new one)', async () => {
  const form = (body, origin) => call('/auth/cancel', { token: 'new@x.com', method: 'POST', body, headers: { ...(origin ? { origin } : {}), 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal((await form('confirm=new%40x.com')).status, 403); // no Origin
  assert.equal((await form('confirm=new%40x.com', 'https://evil.example')).status, 403);
  const wrong = await form('confirm=other%40x.com', PUBLIC);
  assert.equal(wrong.status, 400);
  assert.match(await wrong.text(), /nothing was cancelled/);
  assert.ok(book.look('new@x.com').account); // still there
  const ok = await form('confirm=+NEW%40x.com+', PUBLIC); // spaces and capitals do not matter
  assert.equal(ok.status, 200);
  const page = await ok.text();
  assert.match(page, /Account cancelled/);
  assert.match(page, /href="\/cdn-cgi\/access\/logout">Sign out/);
  assert.equal(book.look('new@x.com').missing, true);
  assert.equal((await form('confirm=new%40x.com', PUBLIC)).status, 404); // nothing left to cancel
});

const KEY_TAIL = 'x'.repeat(43); // an AI key is <account id>.<43 random characters>

test('an AI key reaches its account\'s bot without a sign-in: key passed on, caller address added, cookies not', async () => {
  const res = await call('/api/ai/account', { headers: { authorization: `Bearer a.${KEY_TAIL}`, cookie: 'bot_session=s; other=1' } });
  assert.equal(res.status, 201);
  const got = seen.at(-1);
  assert.equal(got.url, '/api/ai/account');
  assert.equal(got.headers.authorization, `Bearer a.${KEY_TAIL}`); // the bot checks the whole key
  assert.equal(got.headers['x-forwarded-for'], '127.0.0.1');
  assert.equal(got.headers.cookie, 'other=1');
});

test('an AI key for no account, a blocked account, or outside /api/ai/: nothing reaches a bot', async () => {
  const before = seen.length;
  for (const id of ['nobody', 'blocked']) {
    const res = await call('/api/ai/account', { headers: { authorization: `Bearer ${id}.${KEY_TAIL}` } });
    assert.equal(res.status, 401);
    assert.match((await res.json()).message, /Wrong AI key/);
  }
  const elsewhere = await call('/api/status', { headers: { authorization: `Bearer a.${KEY_TAIL}` } });
  assert.equal(elsewhere.status, 403); // a key opens only the AI routes: the rest still needs a sign-in
  const other = await call('/api/ai/account', { headers: { authorization: `Bearer a.${KEY_TAIL}`, origin: 'https://evil.example' } });
  assert.equal(other.status, 403);
  const noKey = await call('/api/ai/account');
  assert.equal(noKey.status, 403); // no key = the usual sign-in
  assert.equal(seen.length, before);
});
