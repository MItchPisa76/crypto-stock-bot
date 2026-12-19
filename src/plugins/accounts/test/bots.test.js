import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { BotRunner } from '../bots.js';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bots-'));
  const spawned = [];
  const timers = [];
  let now = 0;
  const spawn = (cmd, args, opts) => {
    const child = Object.assign(new EventEmitter(), { killed: null, kill(sig) { this.killed = sig; } });
    spawned.push({ cmd, args, opts, child });
    return child;
  };
  const runner = new BotRunner({
    root: '/repo', dir, envFor: (a) => ({ PORT: String(a.port) }), spawn,
    setTimer: (fn, ms) => timers.push({ fn, ms }), now: () => now, log: () => {},
  });
  return { dir, spawned, timers, runner, tick: (ms) => { now += ms; } };
}

const account = { email: 'a@x.com', id: 'a-x-com', port: 3101 };

test('start: node src/server.js from the repo with the account\'s environment, folder made', () => {
  const { dir, spawned, runner } = setup();
  runner.start(account);
  assert.equal(spawned.length, 1);
  assert.deepEqual(spawned[0].args, ['src/server.js']);
  assert.equal(spawned[0].opts.cwd, '/repo');
  assert.deepEqual(spawned[0].opts.env, { PORT: '3101' });
  assert.ok(fs.existsSync(path.join(dir, 'a-x-com', 'data')));
});

test('a bot that stops is started again, waiting longer each time, from 5 s again after a steady run', () => {
  const { spawned, timers, runner, tick } = setup();
  runner.start(account);
  spawned[0].child.emit('exit', 1);
  assert.equal(timers[0].ms, 5000);
  timers[0].fn();
  assert.equal(spawned.length, 2);
  spawned[1].child.emit('exit', 1);
  assert.equal(timers[1].ms, 10000);
  timers[1].fn();
  tick(11 * 60 * 1000);
  spawned[2].child.emit('exit', 1);
  assert.equal(timers[2].ms, 5000);
});

test('stopAll: every bot gets SIGTERM and none is started again', () => {
  const { spawned, timers, runner } = setup();
  runner.start(account);
  runner.start({ ...account, id: 'b', email: 'b@x.com', port: 3102 });
  runner.stopAll();
  assert.deepEqual(spawned.map((s) => s.child.killed), ['SIGTERM', 'SIGTERM']);
  spawned[0].child.emit('exit', 0);
  assert.equal(timers.length, 0);
});

test('stop: one bot gets SIGTERM, is not started again, and SIGKILL only if it does not exit in time', async () => {
  const { spawned, timers, runner } = setup();
  runner.start(account);
  runner.start({ ...account, id: 'b', email: 'b@x.com', port: 3102 });
  const stopping = runner.stop(account);
  assert.equal(spawned[0].child.killed, 'SIGTERM');
  assert.equal(spawned[1].child.killed, null); // the other bot runs on
  spawned[0].child.emit('exit', 0);
  await stopping;
  assert.equal(timers.filter((t) => t.ms !== 15_000).length, 0); // no restart
  const stuck = runner.stop({ id: 'b' });
  timers.filter((t) => t.ms === 15_000).at(-1).fn(); // never exited: killed
  await stuck;
  assert.equal(spawned[1].child.killed, 'SIGKILL');
  await runner.stop({ id: 'nobody' }); // nothing to stop
});

test('start: an account without a .env gets a starter one; an existing .env is never changed', () => {
  const { dir, runner } = setup();
  runner.start(account);
  const file = path.join(dir, 'a-x-com', '.env');
  assert.match(fs.readFileSync(file, 'utf8'), /^# Settings for the account a@x\.com/);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fs.writeFileSync(file, 'ASSETS=demo:X\n');
  runner.start(account);
  assert.equal(fs.readFileSync(file, 'utf8'), 'ASSETS=demo:X\n');
});
