import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { GuestBook, guestEnv, guestRoot } from '../guests.js';

// A GuestBook with a fake spawn and a clock the test moves; files in a temporary folder.
function setup({ max = 2, idleMs = 60_000 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guests-'));
  const spawned = [];
  let now = 0;
  const spawn = (cmd, args, opts) => {
    const child = Object.assign(new EventEmitter(), { killed: null, kill(sig) { this.killed = sig; this.emit('exit', 0); } });
    spawned.push({ cmd, args, opts, child });
    return child;
  };
  const book = new GuestBook({ code: '/repo', dir, max, firstPort: 3201, idleMs, endPath: '/auth/public/end', spawn, now: () => now, log: () => {} });
  return { dir, spawned, book, tick: (ms) => { now += ms; } };
}

test('guestRoot: a folder in memory (/dev/shm) when the system has it', () => {
  const root = guestRoot();
  assert.match(root, /crypto-stock-bot-public$/);
  if (fs.existsSync('/dev/shm')) assert.ok(root.startsWith('/dev/shm'));
});

test('guestEnv: own folder, this computer only, never real money, no alerts, plugins locked, no log files, no owner keys', () => {
  const env = guestEnv({ port: 3201 }, {
    home: '/mem/g1', endPath: '/auth/public/end',
    env: { PATH: '/bin', ALPACA_API_KEY: 'secret', LIVE_TRADING: 'true', TELEGRAM_BOT_TOKEN: 't' },
  });
  assert.equal(env.DATA_DIR, path.join('/mem/g1', 'data'));
  assert.equal(env.ENV_FILE, path.join('/mem/g1', '.env'));
  assert.equal(env.HOST, '127.0.0.1');
  assert.equal(env.PORT, '3201');
  assert.equal(env.LIVE_TRADING, 'false');
  assert.equal(env.ACCOUNT_GUEST, 'true');
  assert.equal(env.ACCOUNT_SIGN_OUT, '/auth/public/end');
  assert.equal(env.PLUGINS_LOCKED, 'true');
  assert.equal(env.LOG_FILES, 'off');
  assert.deepEqual(env.PLUGINS_DISABLED.split(','), ['notify-telegram', 'notify-email']);
  assert.ok(env.PLUGINS_ENABLED.split(',').includes('paper-reset'));
  assert.equal(env.PATH, '/bin');
  assert.equal(env.ALPACA_API_KEY, undefined);
  assert.equal(env.TELEGRAM_BOT_TOKEN, undefined);
  assert.equal(env.DEMO, undefined);
  assert.equal(guestEnv({ port: 1 }, { home: '/m', endPath: '/e', demo: true, env: {} }).DEMO, 'true');
});

test('start: node src/server.js in the code folder, a fresh folder and port each; full at max', () => {
  const { dir, spawned, book } = setup({ max: 2 });
  const a = book.start().guest;
  const b = book.start().guest;
  assert.deepEqual(spawned.map((s) => s.args), [['src/server.js'], ['src/server.js']]);
  assert.equal(spawned[0].opts.cwd, '/repo');
  assert.equal(spawned[0].opts.env.PORT, '3201');
  assert.deepEqual([a.port, b.port], [3201, 3202]);
  assert.notEqual(a.id, b.id);
  assert.ok(fs.existsSync(path.join(dir, a.id, 'data')));
  assert.deepEqual(book.start(), { refused: 'full' });
  assert.equal(book.find(a.id), a);
  assert.equal(book.find('nope'), null);
  assert.equal(book.find(undefined), null);
});

test('end: SIGTERM, off the list, folder deleted; its port is used again', () => {
  const { dir, spawned, book } = setup();
  const a = book.start().guest;
  book.start();
  assert.equal(book.end(a.id), true);
  assert.equal(spawned[0].child.killed, 'SIGTERM');
  assert.equal(book.find(a.id), null);
  assert.equal(fs.existsSync(path.join(dir, a.id)), false);
  assert.equal(book.end(a.id), false);
  assert.equal(book.start().guest.port, 3201);
});

test('a public bot that stops by itself is not started again and its files go', () => {
  const { dir, spawned, book } = setup();
  const a = book.start().guest;
  spawned[0].child.emit('exit', 1);
  assert.equal(book.find(a.id), null);
  assert.equal(fs.existsSync(path.join(dir, a.id)), false);
  assert.equal(spawned.length, 1);
});

test('sweep: only bots with no open request for longer than idleMs are stopped', () => {
  const { book, tick } = setup({ idleMs: 60_000 });
  const busy = book.start().guest;
  const idle = book.start().guest;
  const done = book.visit(busy); // an open live-updates stream
  tick(120_000);
  book.sweep();
  assert.ok(book.find(busy.id));
  assert.equal(book.find(idle.id), null);
  done();
  done(); // a second call changes nothing
  assert.equal(busy.open, 0);
  tick(30_000);
  book.sweep();
  assert.ok(book.find(busy.id)); // the idle time counts from the end of its last request
  tick(31_000);
  book.sweep();
  assert.equal(book.find(busy.id), null);
});

test('stopAll and clearLeftovers: every bot stopped, the whole folder removed', () => {
  const { dir, spawned, book } = setup();
  book.start();
  book.start();
  book.stopAll();
  assert.ok(spawned.every((s) => s.child.killed === 'SIGTERM'));
  assert.equal(book.guests.size, 0);
  fs.mkdirSync(path.join(dir, 'left-over'));
  book.clearLeftovers();
  assert.equal(fs.existsSync(dir), false);
});
