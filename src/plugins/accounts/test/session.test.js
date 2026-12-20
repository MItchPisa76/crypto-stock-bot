import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseCookies, sign, unsign, cookieHeader, sessionSecret } from '../session.js';

test('parseCookies: name=value pairs, decoded', () => {
  assert.deepEqual(parseCookies('a=1; b=x%20y;  c=='), { a: '1', b: 'x y', c: '=' });
  assert.deepEqual(parseCookies(undefined), {});
});

test('sign / unsign: the value back; a changed value, another secret or an old one = null', () => {
  const text = sign({ email: 'a@x.com', exp: 2000 }, 's1');
  assert.deepEqual(unsign(text, 's1', 1000), { email: 'a@x.com', exp: 2000 });
  assert.equal(unsign(text, 's2', 1000), null);
  assert.equal(unsign(text, 's1', 2000), null); // expired
  const [, sig] = text.split('.');
  const forged = `${Buffer.from(JSON.stringify({ email: 'boss@x.com', exp: 2000 })).toString('base64url')}.${sig}`;
  assert.equal(unsign(forged, 's1', 1000), null);
  for (const bad of ['', 'x', 'a.b.c', undefined]) assert.equal(unsign(bad, 's1', 1000), null);
});

test('cookieHeader: HttpOnly, SameSite=Lax, Secure only on https', () => {
  assert.equal(cookieHeader('n', 'v v', { maxAgeS: 60, secure: true }), 'n=v%20v; Path=/; HttpOnly; SameSite=Lax; Max-Age=60; Secure');
  assert.doesNotMatch(cookieHeader('n', 'v', { maxAgeS: 0, secure: false }), /Secure/);
});

test('cookieHeader: without maxAgeS a browser-session cookie (no Max-Age); 0 still clears', () => {
  assert.equal(cookieHeader('n', 'v', { secure: false }), 'n=v; Path=/; HttpOnly; SameSite=Lax');
  assert.match(cookieHeader('n', '', { maxAgeS: 0, secure: false }), /Max-Age=0$/);
});

test('sessionSecret: made once, kept in the file, readable by this user only', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acc-')), 'sub', 'session.key');
  const first = sessionSecret(file);
  assert.ok(first.length >= 40);
  assert.equal(sessionSecret(file), first);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});
