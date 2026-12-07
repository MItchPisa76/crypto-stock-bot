import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writePid, readPid, removePid, isAlive, portBusyText } from '../src/pidFile.js';

test('pid file: written, read, removed only by its owner', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pid-'));
  assert.equal(readPid({ root }), null);
  writePid({ root, pid: 1234, port: 3000, now: 5 });
  assert.deepEqual(readPid({ root }), { pid: 1234, port: 3000, startedAt: 5 });
  removePid({ root, pid: 999 });
  assert.ok(readPid({ root }), 'another process does not remove it');
  removePid({ root, pid: 1234 });
  assert.equal(readPid({ root }), null);
  fs.writeFileSync(path.join(root, 'data', 'bot.pid'), 'garbage');
  assert.equal(readPid({ root }), null);
  assert.equal(isAlive(process.pid), true);
});

test('busy port: names the other bot when it is alive on that port, else another program', () => {
  const bot = portBusyText({ port: 3000, host: '127.0.0.1', info: { pid: 42, port: 3000, startedAt: Date.now() }, alive: true });
  assert.match(bot, /did not start \(nothing was traded or changed\)/);
  assert.match(bot, /Another copy of the bot is already running \(process 42/);
  assert.match(bot, /open http:\/\/localhost:3000/);
  assert.match(bot, /npm run stop, then npm start/);
  for (const info of [null, { pid: 42, port: 3000, startedAt: 0 }]) {
    const other = portBusyText({ port: 3000, host: '127.0.0.1', info, alive: false });
    assert.match(other, /Another program/);
    assert.match(other, /PORT=3001 npm start/);
  }
});
