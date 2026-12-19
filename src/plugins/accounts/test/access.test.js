import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyAccessToken, AccessChecker, UnknownKey, issuerOf } from '../access.js';
import { makeKey, signToken, goodClaims, TEAM, AUD, NOW } from './tokens.js';

const key = makeKey('k1');
const other = makeKey('k2');
const check = (token, opts = {}) => verifyAccessToken(token, { teamDomain: TEAM, aud: AUD, keys: [key.jwk], now: NOW, ...opts });

test('issuerOf: with or without https and slash', () => {
  assert.equal(issuerOf('myteam.cloudflareaccess.com'), 'https://myteam.cloudflareaccess.com');
  assert.equal(issuerOf('https://myteam.cloudflareaccess.com/'), 'https://myteam.cloudflareaccess.com');
});

test('a good token gives the email in lowercase; aud may be a plain string', () => {
  assert.deepEqual(check(signToken(key, goodClaims())), { email: 'mitch@example.com' });
  assert.deepEqual(check(signToken(key, goodClaims({ aud: AUD }))), { email: 'mitch@example.com' });
});

test('refused: missing, unreadable, other algorithm, wrong signature', () => {
  assert.throws(() => check(undefined), /no sign-in token/);
  assert.throws(() => check('a.b.c'), /unreadable/);
  assert.throws(() => check(signToken(key, goodClaims(), { alg: 'HS256' })), /type/);
  const forged = signToken({ ...other, jwk: { ...other.jwk, kid: 'k1' } }, goodClaims()); // signed by another key under k1's id
  assert.throws(() => check(forged), /signature/);
  const [h, , s] = signToken(key, goodClaims()).split('.');
  const changed = `${h}.${Buffer.from(JSON.stringify(goodClaims({ email: 'x@evil.com' }))).toString('base64url')}.${s}`;
  assert.throws(() => check(changed), /signature/);
});

test('refused: another team, another application, expired, not valid yet, no email', () => {
  assert.throws(() => check(signToken(key, goodClaims({ iss: 'https://evil.cloudflareaccess.com' }))), /another Cloudflare team/);
  assert.throws(() => check(signToken(key, goodClaims({ aud: ['other-app'] }))), /another application/);
  assert.throws(() => check(signToken(key, goodClaims({ exp: NOW / 1000 - 120 }))), /expired/);
  assert.throws(() => check(signToken(key, goodClaims({ nbf: NOW / 1000 + 600 }))), /not valid yet/);
  assert.throws(() => check(signToken(key, goodClaims({ email: undefined }))), /no email/);
  assert.throws(() => check(signToken(key, goodClaims()), { aud: '' }), /another application/);
});

test('an unknown key id is UnknownKey', () => {
  assert.throws(() => check(signToken(other, goodClaims())), UnknownKey);
});

function fakeCerts(lists) {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    return { ok: true, json: async () => ({ keys: lists[Math.min(calls.length - 1, lists.length - 1)] }) };
  };
  return { fetchFn, calls };
}

test('AccessChecker: reads the key list once, again for a new key id (rotation) at most once a minute', async () => {
  let now = NOW;
  const { fetchFn, calls } = fakeCerts([[key.jwk], [key.jwk, other.jwk]]);
  const checker = new AccessChecker({ teamDomain: TEAM, aud: AUD, fetchFn, now: () => now });
  assert.deepEqual(await checker.verify(signToken(key, goodClaims())), { email: 'mitch@example.com' });
  await checker.verify(signToken(key, goodClaims()));
  assert.deepEqual(calls, [`https://${TEAM}/cdn-cgi/access/certs`]);
  await assert.rejects(checker.verify(signToken(other, goodClaims())), UnknownKey); // just read: no second read yet
  now += 61_000;
  assert.deepEqual(await checker.verify(signToken(other, goodClaims())), { email: 'mitch@example.com' });
  assert.equal(calls.length, 2);
});

test('AccessChecker: a failed key list read refuses the request', async () => {
  const checker = new AccessChecker({ teamDomain: TEAM, aud: AUD, fetchFn: async () => ({ ok: false, status: 500 }), now: () => NOW });
  await assert.rejects(checker.verify(signToken(key, goodClaims())), /answered 500/);
});
