import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { makeGateway } from '../gateway.js';
import { forward } from '../proxy.js';
import { sign } from '../session.js';

// Public access (paper only) through the gateway: a fake public bot that echoes what reached it, a fake
// GuestBook (guests.test.js tests the real one) and a sign-in that lets nobody in, so only the public routes answer.
const seen = [];
const bot = http.createServer((req, res) => {
  seen.push({ url: req.url, headers: req.headers });
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end('{"ok":true}');
});
await new Promise((r) => bot.listen(0, '127.0.0.1', r));
const BOT_PORT = bot.address().port;

const guests = {
  max: 1, list: new Map(), ended: [], visits: 0,
  start() {
    if (this.list.size >= this.max) return { refused: 'full' };
    const guest = { id: `g${this.list.size + this.ended.length + 1}`, port: BOT_PORT };
    this.list.set(guest.id, guest);
    return { guest };
  },
  find(id) { return this.list.get(id) || null; },
  end(id) { this.ended.push(id); return this.list.delete(id); },
  visit() { this.visits++; return () => { this.visits--; }; },
};
const SECRET = 'test-secret';
const PUBLIC = 'https://bot.example.com';
const verify = async () => { throw new Error('Not signed in'); };
const open = { guests, secret: SECRET, idleMinutes: 15 };
const gateway = http.createServer(makeGateway({ verify, book: {}, publicUrl: PUBLIC, max: 3, open, forward }));
const closed = http.createServer(makeGateway({ verify, book: {}, publicUrl: PUBLIC, max: 3, forward }));
await new Promise((r) => gateway.listen(0, '127.0.0.1', r));
await new Promise((r) => closed.listen(0, '127.0.0.1', r));
const GW = `http://127.0.0.1:${gateway.address().port}`;
const CLOSED = `http://127.0.0.1:${closed.address().port}`;
after(() => { bot.close(); gateway.close(); closed.close(); });

const cookieOf = (res) => (res.headers.get('set-cookie') || '').split(';')[0];
const startPublic = () => fetch(`${GW}/auth/public`, { method: 'POST', redirect: 'manual', headers: { origin: PUBLIC } });

test('the cookie policy is open to everyone; it names the public cookie only when public access is on', async () => {
  const on = await fetch(`${GW}/auth/cookies`);
  assert.equal(on.status, 200);
  const text = await on.text();
  assert.match(text, /Cookie policy/);
  assert.match(text, /bot_guest/);
  assert.match(text, /about 15 minutes/);
  const off = await (await fetch(`${CLOSED}/auth/cookies`)).text();
  assert.doesNotMatch(off, /bot_guest/);
  assert.equal(seen.length, 0);
});

test('without public access the public addresses are not there (sign-in still needed)', async () => {
  const res = await fetch(`${CLOSED}/auth/public`, { method: 'POST', redirect: 'manual', headers: { origin: PUBLIC } });
  assert.equal(res.status, 403);
});

test('public access starts only from this site\'s own form', async () => {
  for (const headers of [{}, { origin: 'https://evil.example.com' }]) {
    const res = await fetch(`${GW}/auth/public`, { method: 'POST', redirect: 'manual', headers });
    assert.equal(res.status, 403);
  }
  assert.equal(guests.list.size, 0);
});

test('Public access goes back to the page the visitor asked for, never to another site', async () => {
  for (const [back, to] of [['%2Fportfolio%3Fx%3D1', '/portfolio?x=1'], ['%2F%2Fevil.com', '/']]) {
    const res = await fetch(`${GW}/auth/public`, { method: 'POST', redirect: 'manual', body: `back=${back}`, headers: { origin: PUBLIC, 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), to);
    guests.end([...guests.list.keys()].at(-1)); // room for the next one (max 1)
  }
});

test('Public access: a bot of its own, a browser-session cookie; requests reach it without the cookie; End session stops it', async () => {
  const res = await startPublic();
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/');
  const setCookie = res.headers.get('set-cookie');
  assert.match(setCookie, /^bot_guest=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.doesNotMatch(setCookie, /Max-Age/); // gone when the browser closes
  const cookie = cookieOf(res);
  const api = await fetch(`${GW}/api/status`, { headers: { cookie: `${cookie}; theme=dark` } });
  assert.equal(api.status, 200);
  const last = seen.at(-1);
  assert.equal(last.url, '/api/status');
  assert.equal(last.headers.cookie, 'theme=dark');
  assert.equal(guests.visits, 0); // the request ended
  const blocked = await fetch(`${GW}/api/status`, { headers: { cookie, origin: 'https://evil.example.com' } });
  assert.equal(blocked.status, 403);

  const end = await fetch(`${GW}/auth/public/end`, { headers: { cookie } });
  assert.equal(end.status, 200);
  assert.match(await end.text(), /Public session ended/);
  assert.match(end.headers.get('set-cookie'), /^bot_guest=; .*Max-Age=0/);
  assert.equal(guests.list.size, 0);
});

test('a cookie for a bot that has stopped: a page says so, an API call gets 410, the cookie goes', async () => {
  const cookie = `bot_guest=${encodeURIComponent(sign({ id: 'gone', exp: Date.now() + 60_000 }, SECRET))}`;
  const page = await fetch(`${GW}/`, { headers: { cookie, accept: 'text/html' } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /public session has ended/);
  assert.match(page.headers.get('set-cookie'), /Max-Age=0/);
  const api = await fetch(`${GW}/api/status`, { headers: { cookie } });
  assert.equal(api.status, 410);
});

test('a forged or expired cookie is no public session (sign-in needed)', async () => {
  const { guest } = guests.start();
  const forged = `bot_guest=${encodeURIComponent(sign({ id: guest.id, exp: Date.now() + 60_000 }, 'other-secret'))}`;
  const expired = `bot_guest=${encodeURIComponent(sign({ id: guest.id, exp: Date.now() - 1 }, SECRET))}`;
  const before = seen.length;
  for (const cookie of [forged, expired]) assert.equal((await fetch(`${GW}/api/status`, { headers: { cookie } })).status, 403);
  assert.equal(seen.length, before);
  guests.end(guest.id);
});

test('every place in use: 503 page; a new Public access ends the visitor\'s earlier public bot first', async () => {
  const first = await startPublic();
  const cookie = cookieOf(first);
  const firstId = [...guests.list.keys()][0];
  const full = await startPublic();
  assert.equal(full.status, 503);
  assert.match(await full.text(), /Every public place is in use/);
  const again = await fetch(`${GW}/auth/public`, { method: 'POST', redirect: 'manual', headers: { origin: PUBLIC, cookie } });
  assert.equal(again.status, 303);
  assert.ok(guests.ended.includes(firstId));
  assert.equal(guests.list.size, 1);
});
