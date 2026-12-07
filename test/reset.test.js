import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-reset-${process.pid}.json`);

const { startReset, afterReset, SCRIPT, clean } = await import('../src/notify/update.js');
const { handleCommand } = await import('../src/notify/telegramCommands.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'reset-'));
function fakeSpawn() {
  const calls = [];
  const impl = (cmd, args, opts) => { const c = new EventEmitter(); c.unref = () => {}; calls.push({ cmd, args, opts, c }); return c; };
  return { calls, impl };
}

test('/reset asks for /confirm, then starts the update', async () => {
  let started = 0;
  const ctx = { pending: null, startReset: () => { started++; return 'Updating in 5 seconds'; } };
  const ask = await handleCommand('/reset', { live: { positions: { a: {} } } }, ctx);
  assert.match(ask, /git pull, npm install, cd client, npm install, cd \.\., npm start/);
  assert.match(ask, /real-money position keeps its stop-loss/);
  assert.equal(started, 0);
  assert.equal(await handleCommand('/confirm', {}, ctx), 'Updating in 5 seconds');
  assert.equal(started, 1);
  await handleCommand('/update', {}, ctx);
  await handleCommand('/list', { executor: { positions: {} }, live: { positions: {} }, symbols: [], state: {}, assets: [] }, ctx).catch(() => {});
  assert.match(await handleCommand('/confirm', {}, ctx), /Nothing to confirm/, 'another command cancels');
});

test('startReset: detached bash with fixed script, pid from the environment; a failure is reported and the bot keeps running', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.git'));
  const f = fakeSpawn();
  const fails = [];
  const reply = startReset({ root, pid: 4242, demo: true, spawnImpl: f.impl, platform: 'linux', onFail: (t) => fails.push(t) });
  assert.match(reply, /Updating in 5 seconds/);
  const { cmd, args, opts, c } = f.calls[0];
  assert.equal(cmd, 'bash');
  assert.deepEqual(args, ['-c', SCRIPT]);
  assert.equal(opts.detached, true);
  assert.equal(opts.cwd, root);
  assert.equal(opts.env.BOT_PID, '4242');
  assert.equal(opts.env.START_ARGS, '-- --demo');
  assert.equal(opts.env.DELAY, '5');
  assert.ok(fs.existsSync(path.join(root, 'data', 'reset.json')));
  assert.match(startReset({ root, spawnImpl: f.impl, platform: 'linux' }), /already running/);

  fs.writeFileSync(path.join(root, 'data', 'reset.log'), '[2026-01-01 10:00:00] git pull\nfatal: could not read from https://me:ghp_secret@github.com/x/y\n[2026-01-01 10:00:01] git pull failed: the bot keeps running the current version\n');
  c.emit('exit', 11);
  assert.equal(fails.length, 1);
  assert.match(fails[0], /Update failed/);
  assert.match(fails[0], /https:\/\/\*\*\*@github\.com/);
  assert.doesNotMatch(fails[0], /ghp_secret/);
  assert.ok(!fs.existsSync(path.join(root, 'data', 'reset.json')), 'no "restarted" message after a failure');
});

test('startReset refuses on Windows and outside a git clone', () => {
  const f = fakeSpawn();
  assert.match(startReset({ root: tmp(), spawnImpl: f.impl, platform: 'win32' }), /needs bash/);
  assert.match(startReset({ root: tmp(), spawnImpl: f.impl, platform: 'linux' }), /not a git clone/);
  assert.equal(f.calls.length, 0);
});

test('afterReset: one message after a /reset restart, none otherwise', () => {
  const root = tmp();
  assert.equal(afterReset({ root }), null);
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, 'data', 'reset.json'), JSON.stringify({ at: Date.now() }));
  fs.writeFileSync(path.join(root, 'data', 'reset.log'), '[2026-01-01 10:00:00] git pull\nUpdating 1a2b..3c4d\n[2026-01-01 10:00:09] npm start\n2026 [INFO] server up\n');
  const msg = afterReset({ root, version: '9.9.9' });
  assert.match(msg, /Bot restarted after \/reset, version 9\.9\.9/);
  assert.match(msg, /- git pull\n  Updating 1a2b\.\.3c4d/);
  assert.doesNotMatch(msg, /server up/);
  assert.equal(afterReset({ root }), null, 'only once');
  fs.writeFileSync(path.join(root, 'data', 'reset.json'), JSON.stringify({ at: Date.now() - 3600_000 }));
  assert.equal(afterReset({ root }), null, 'stale');
  assert.equal(clean('x https://a:b@h/y'), 'x https://***@h/y');
});

test('the bash script: pulls, installs in both folders, stops the bot, then runs npm start', { skip: process.platform === 'win32' }, async () => {
  const dir = tmp();
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  const origin = path.join(dir, 'origin.git');
  git(dir, 'init', '-q', '--bare', origin);
  const seed = path.join(dir, 'seed');
  git(dir, 'clone', '-q', origin, seed);
  fs.writeFileSync(path.join(seed, 'a.txt'), '1');
  git(seed, 'add', '.'); git(seed, 'commit', '-qm', 'one'); git(seed, 'push', '-q', 'origin', 'HEAD');
  const work = path.join(dir, 'work');
  git(dir, 'clone', '-q', origin, work);
  fs.mkdirSync(path.join(work, 'client'));
  fs.writeFileSync(path.join(seed, 'a.txt'), '2');
  git(seed, 'commit', '-qam', 'two'); git(seed, 'push', '-q', 'origin', 'HEAD');

  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const record = path.join(dir, 'npm-calls.txt');
  fs.writeFileSync(path.join(bin, 'npm'), `#!/usr/bin/env bash\necho "$(basename "$PWD") $*" >> "${record}"\n`, { mode: 0o755 });
  const bot = spawn('sleep', ['60']);
  const out = fs.openSync(path.join(dir, 'log.txt'), 'w');
  const code = await new Promise((resolve) => {
    const c = spawn('bash', ['-c', SCRIPT], { cwd: work, stdio: ['ignore', out, out], env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, BOT_PID: String(bot.pid), START_ARGS: '-- --demo', DELAY: '0', GIT_TERMINAL_PROMPT: '0' } });
    c.on('exit', resolve);
  });
  fs.closeSync(out);
  const log = fs.readFileSync(path.join(dir, 'log.txt'), 'utf8');
  assert.equal(code, 0, log);
  assert.equal(fs.readFileSync(path.join(work, 'a.txt'), 'utf8'), '2', 'pulled');
  assert.deepEqual(fs.readFileSync(record, 'utf8').trim().split('\n'), ['work install', 'client install', 'work start -- --demo']);
  assert.equal(bot.exitCode !== null || bot.signalCode !== null, true, 'the old bot was stopped');
  assert.match(log, /stopping the bot/);
});
