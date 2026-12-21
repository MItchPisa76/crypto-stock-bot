import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KeyStore, prefixOf } from '../keys.js';
import { requireAiKey, bearerOf, callerOf } from '../auth.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ai-keys-')), 'ai-research.json');

test('a key is shown once and saved only as a hash; a new key replaces the old one; remove turns access off', () => {
  const file = tmp();
  const keys = new KeyStore({ file, now: () => 1000 });
  assert.deepEqual(keys.view(), { hasKey: false });
  const key = keys.create('acme');
  assert.match(key, /^acme\.[\w-]{43}$/);
  assert.ok(!fs.readFileSync(file, 'utf8').includes(key.split('.')[1]));
  assert.equal(new KeyStore({ file }).check(key), true); // kept across a restart
  assert.equal(keys.check(`${key}x`), false);
  assert.equal(keys.check(''), false);
  const next = keys.create('acme');
  assert.equal(keys.check(key), false);
  assert.equal(keys.check(next), true);
  assert.deepEqual(keys.view(), { hasKey: true, prefix: 'acme', createdAt: 1000, lastUsedAt: 1000 });
  keys.remove();
  assert.equal(keys.check(next), false);
  assert.equal(fs.existsSync(file), false);
  assert.throws(() => keys.create('Bad Prefix'), /Bad key prefix/);
});

test('prefixOf reads the account part of a key', () => {
  assert.equal(prefixOf(`a-x-com.${'y'.repeat(43)}`), 'a-x-com');
  assert.equal(prefixOf('a-x-com.short'), null);
  assert.equal(prefixOf('nodot'), null);
});

function fakeRes() {
  return { code: 200, body: null, headers: {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, set(k, v) { this.headers[k] = v; } };
}

test('requireAiKey: no key made = off; a wrong key is refused and counted; after 5 wrong keys a minute of 429', () => {
  const keys = new KeyStore();
  let t = 0;
  const auth = requireAiKey(keys, { now: () => t });
  const run = (authorization, ip = '1.2.3.4') => { const res = fakeRes(); let passed = false; auth({ headers: { authorization }, ip }, res, () => { passed = true; }); return { res, passed }; };
  assert.match(run('Bearer x').res.body.message, /AI access is off/);
  const key = keys.create('bot');
  assert.equal(run(`Bearer ${key}`).passed, true);
  for (let i = 0; i < 5; i++) assert.equal(run('Bearer wrong').res.code, 401);
  assert.equal(run(`Bearer ${key}`).res.code, 429); // even the right key waits now
  assert.equal(run(`Bearer ${key}`, '5.6.7.8').passed, true); // another caller is not affected
  t = 61_000;
  assert.equal(run(`Bearer ${key}`).passed, true);
});

test('bearerOf and callerOf: X-Forwarded-For only from this computer (the gateway)', () => {
  assert.equal(bearerOf({ headers: { authorization: 'Bearer abc' } }), 'abc');
  assert.equal(bearerOf({ headers: { authorization: 'Basic abc' } }), '');
  assert.equal(callerOf({ ip: '127.0.0.1', headers: { 'x-forwarded-for': '9.9.9.9' } }), '9.9.9.9');
  assert.equal(callerOf({ ip: '8.8.8.8', headers: { 'x-forwarded-for': '9.9.9.9' } }), '8.8.8.8');
});
