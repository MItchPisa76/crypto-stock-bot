// Several public addresses (addresses.js): each request is answered on the address it arrived on, so the
// Google sign-in comes back to that same address. Fake Google token address, fake bot; no network.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseAddresses, addressFor } from '../addresses.js';
import { gatewaySettings } from '../settings.js';
import { GoogleSignIn, CALLBACK_PATH } from '../google.js';
import { makeGateway } from '../gateway.js';
import { forward } from '../proxy.js';
import { AccountBook } from '../book.js';

const MAIN = 'https://bot.example.com';
const LOCAL = 'http://localhost:3000';
const LIST = [MAIN, LOCAL];

test('parseAddresses: one address or several, trailing slashes and spaces dropped', () => {
  assert.deepEqual(parseAddresses('https://bot.example.com/'), [MAIN]);
  assert.deepEqual(parseAddresses(' https://bot.example.com/ , http://localhost:3000 ,'), LIST);
  assert.deepEqual(parseAddresses(''), []);
  assert.deepEqual(parseAddresses(undefined), []);
});

test('addressFor: the listed address of the Host header, else the main one; never an unlisted host', () => {
  assert.equal(addressFor({ headers: { host: 'localhost:3000' } }, LIST), LOCAL);
  assert.equal(addressFor({ headers: { host: 'BOT.example.com' } }, LIST), MAIN);
  assert.equal(addressFor({ headers: { host: 'evil.example.com' } }, LIST), MAIN);
  assert.equal(addressFor({ headers: {} }, LIST), MAIN);
  assert.equal(addressFor({ headers: { host: 'localhost' } }, LIST), MAIN); // the port is part of the host
});

test('gatewaySettings: ACCOUNTS_PUBLIC_URL may list several addresses; the first is the main one', () => {
  const { settings, missing } = gatewaySettings({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's', ACCOUNTS_PUBLIC_URL: 'https://bot.example.com/,http://localhost:3000' });
  assert.deepEqual(missing, []);
  assert.equal(settings.publicUrl, MAIN);
  assert.deepEqual(settings.publicUrls, LIST);
  assert.deepEqual(gatewaySettings({ ACCOUNTS_PUBLIC_URL: 'https://bot.example.com/' }).settings.publicUrls, [MAIN]);
});

// A gateway with both addresses in front of a fake bot.
const NOW = 1_800_000_000_000;
const CLIENT = 'client-1.apps.googleusercontent.com';
const idToken = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const bot = http.createServer((req, res) => res.end('dashboard'));
await new Promise((r) => bot.listen(0, '127.0.0.1', r));
const book = new AccountBook({
  accounts: [{ email: 'a@x.com', id: 'a', port: bot.address().port, allowed: true }],
  rule: {}, firstPort: 1, max: 5, save: () => {}, start: () => {},
});
const asked = [];
let googleSays = null;
const fakeFetch = async (url, init) => {
  asked.push(new URLSearchParams(init.body));
  return { ok: true, status: 200, json: async () => googleSays };
};
const auth = new GoogleSignIn({ clientId: CLIENT, clientSecret: 'shh', publicUrl: MAIN, publicUrls: LIST, secret: 'k', fetch: fakeFetch, now: () => NOW });
const gateway = http.createServer(makeGateway({ auth, book, publicUrl: MAIN, publicUrls: LIST, max: 5, forward }));
await new Promise((r) => gateway.listen(0, '127.0.0.1', r));
after(() => { bot.close(); gateway.close(); });

/** A request to the gateway as if the browser had opened `host` (fetch cannot set Host). */
function call(path, { host, headers = {}, method = 'GET', body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: gateway.address().port, path, method, headers: { host, ...headers } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const cookiesOf = (res) => (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ');
const tokenFor = (nonce) => idToken({ iss: 'https://accounts.google.com', aud: CLIENT, exp: NOW / 1000 + 3600, nonce, email: 'a@x.com', email_verified: true });

test('signed in on the second address: Google comes back to that address, then the page asked for', async () => {
  const host = 'localhost:3000';
  const first = await call('/portfolio?x=1', { host, headers: { accept: 'text/html' } });
  assert.equal(first.status, 302);
  assert.equal(first.headers.location, '/auth/sign-in?back=%2Fportfolio%3Fx%3D1');
  const login = await call('/auth/google/login?back=%2Fportfolio%3Fx%3D1', { host });
  const to = new URL(login.headers.location);
  assert.equal(to.searchParams.get('redirect_uri'), `${LOCAL}${CALLBACK_PATH}`);
  assert.doesNotMatch(login.headers['set-cookie'][0], /Secure/); // http address: no Secure flag
  googleSays = { id_token: tokenFor(to.searchParams.get('nonce')) };
  const done = await call(`${CALLBACK_PATH}?code=c1&state=${to.searchParams.get('state')}`, { host, headers: { cookie: cookiesOf(login) } });
  assert.equal(done.status, 302);
  assert.equal(done.headers.location, '/portfolio?x=1'); // a path, so the browser stays on localhost:3000
  assert.equal(asked.at(-1).get('redirect_uri'), `${LOCAL}${CALLBACK_PATH}`); // the same one Google was given
  const page = await call('/portfolio?x=1', { host, headers: { cookie: cookiesOf(done) } });
  assert.equal(page.text, 'dashboard');
});

test('the main address still signs in on itself; an unlisted Host gets the main address', async () => {
  for (const host of ['bot.example.com', 'evil.example.com']) {
    const login = await call('/auth/google/login?back=%2F', { host });
    assert.equal(new URL(login.headers.location).searchParams.get('redirect_uri'), `${MAIN}${CALLBACK_PATH}`);
    assert.match(login.headers['set-cookie'][0], /Secure/);
  }
});

test('a form or API call must come from the address it arrived on', async () => {
  const login = await call('/auth/google/login?back=%2F', { host: 'localhost:3000' });
  const to = new URL(login.headers.location);
  googleSays = { id_token: tokenFor(to.searchParams.get('nonce')) };
  const done = await call(`${CALLBACK_PATH}?code=c&state=${to.searchParams.get('state')}`, { host: 'localhost:3000', headers: { cookie: cookiesOf(login) } });
  const cookie = cookiesOf(done);
  assert.equal((await call('/api/x', { host: 'localhost:3000', method: 'POST', headers: { cookie, origin: LOCAL } })).text, 'dashboard');
  const other = await call('/api/x', { host: 'localhost:3000', method: 'POST', headers: { cookie, origin: MAIN } });
  assert.equal(other.status, 403);
});
