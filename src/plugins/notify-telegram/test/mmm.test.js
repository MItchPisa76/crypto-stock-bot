// /reset main, /reset lastPR, /reset 96: restart with the project's MMM.sh (mmm.js). Fake spawn, and the real script
// run against a stand-in MMM.sh in a temporary folder (no network: the pull request check uses a local remote).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-mmm-${process.pid}.json`);

const { startMmm, MMM_SCRIPT, TARGET } = await import('../mmm.js');
const { handleCommand } = await import('../telegramCommands.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mmm-'));
function fakeSpawn() {
  const calls = [];
  const impl = (cmd, args, opts) => { const c = new EventEmitter(); c.unref = () => {}; calls.push({ cmd, args, opts, c }); return c; };
  return { calls, impl };
}
const withMmm = () => { const root = tmp(); fs.writeFileSync(path.join(root, 'MMM.sh'), '#!/bin/sh\n'); return root; };

test('only main, lastpr or a pull request number get through', () => {
  for (const ok of ['main', 'lastpr', '96', '1']) assert.ok(TARGET.test(ok), ok);
  for (const bad of ['merge', '96; rm -rf ~', '$(id)', 'main 2', '', '-1', 'pr-96', '1234567', 'lastPR', 'lastpr; id', 'last']) assert.ok(!TARGET.test(bad), bad);
  const f = fakeSpawn();
  assert.match(startMmm({ target: '96; reboot', root: withMmm(), spawnImpl: f.impl, platform: 'linux' }), /Use \/reset main/);
  assert.equal(f.calls.length, 0, 'nothing started');
});

test('/reset <target> asks for /confirm, then starts MMM.sh; /reset alone still does the update', async () => {
  const seen = [];
  const ctx = { pending: null, startMmm: (o) => { seen.push(o.target); return 'Restarting in 5 seconds'; }, startReset: () => 'Updating in 5 seconds' };
  const ask = await handleCommand('/reset 96', { openPositions: () => [{ live: true }] }, ctx);
  assert.match(ask, /MMM\.sh start 96/);
  assert.match(ask, /pull request 96/);
  assert.match(ask, /real-money position keeps its stop-loss/);
  assert.match(ask, /stays stopped and cannot tell you here/);
  assert.equal(await handleCommand('/confirm', {}, ctx), 'Restarting in 5 seconds');
  assert.deepEqual(seen, ['96']);
  await handleCommand('/reset MAIN', { openPositions: () => [] }, ctx);
  await handleCommand('/confirm', {}, ctx);
  assert.deepEqual(seen, ['96', 'main']);
  assert.match(await handleCommand('/reset merge 96', { openPositions: () => [] }, ctx), /Use \/reset main/);
  assert.match(await handleCommand('/confirm', {}, ctx), /Nothing to confirm/, 'a refused target asks nothing');
  assert.match(await handleCommand('/reset', { openPositions: () => [] }, ctx), /git pull, npm install, cd client/);
  assert.equal(await handleCommand('/confirm', {}, ctx), 'Updating in 5 seconds');
});

test('/reset lastPR asks for /confirm (any letter case), then starts MMM.sh with lastpr; the script finds the number', async () => {
  const seen = [];
  const ctx = { pending: null, startMmm: (o) => { seen.push(o.target); return 'Restarting in 5 seconds'; } };
  const ask = await handleCommand('/reset lastPR', { openPositions: () => [] }, ctx);
  assert.match(ask, /MMM\.sh start <the last pull request number>/);
  assert.match(ask, /the last pull request on GitHub/);
  assert.equal(await handleCommand('/confirm', {}, ctx), 'Restarting in 5 seconds');
  await handleCommand('/reset LASTPR', { openPositions: () => [] }, ctx);
  await handleCommand('/confirm', {}, ctx);
  assert.deepEqual(seen, ['lastpr', 'lastpr']);
  const f = fakeSpawn();
  const reply = startMmm({ target: 'lastpr', root: withMmm(), spawnImpl: f.impl, platform: 'linux', tty: false });
  assert.match(reply, /MMM\.sh start <the last pull request number>: the bot stops, switches to the last pull request on GitHub/);
  assert.equal(f.calls[0].opts.env.MMM_TARGET, 'lastpr', 'a fixed word, never chat text');
  f.calls[0].c.emit('exit', 0);
});

test('/help and the Telegram menu list /reset lastPR', async () => {
  const help = await handleCommand('/help', {}, {});
  assert.match(help, /\/reset lastPR - restart with the newest pull request on GitHub/);
  assert.match(help, /\/reset main - /);
  assert.match(help, /\/reset 96 - /);
});

test('startMmm: detached bash with the fixed script, the target as a variable; output to the terminal when there is one', () => {
  const root = withMmm();
  const f = fakeSpawn();
  const reply = startMmm({ target: '96', root, spawnImpl: f.impl, platform: 'linux', tty: true });
  assert.match(reply, /MMM\.sh start 96/);
  assert.match(reply, /stays in the terminal/);
  const { cmd, args, opts } = f.calls[0];
  assert.equal(cmd, 'bash');
  assert.deepEqual(args, ['-c', MMM_SCRIPT]);
  assert.equal(opts.detached, true);
  assert.equal(opts.cwd, root);
  assert.equal(opts.env.MMM_TARGET, '96');
  assert.equal(opts.env.MMM_LOG, path.join(root, 'data', 'reset.log'));
  assert.equal(opts.env.BOT_RUN_LOOP, undefined);
  assert.deepEqual(opts.stdio, ['ignore', 'inherit', 'inherit']);
  assert.ok(fs.existsSync(path.join(root, 'data', 'reset.json')), 'the restarted bot says it is back');
  assert.match(startMmm({ target: 'main', root, spawnImpl: f.impl, platform: 'linux' }), /already running/);
  f.calls[0].c.emit('exit', 0);

  const g = fakeSpawn();
  assert.match(startMmm({ target: 'main', root, spawnImpl: g.impl, platform: 'linux', tty: false }), /data\/reset\.log/);
  assert.deepEqual(g.calls[0].opts.stdio, ['ignore', 'ignore', 'ignore']);
  g.calls[0].c.emit('exit', 0);
});

test('startMmm: refused without MMM.sh or on Windows; a failed check is reported and the bot keeps running', () => {
  const f = fakeSpawn();
  assert.match(startMmm({ target: 'main', root: tmp(), spawnImpl: f.impl, platform: 'linux' }), /MMM\.sh is not in the bot folder/);
  assert.match(startMmm({ target: 'main', root: withMmm(), spawnImpl: f.impl, platform: 'win32' }), /Windows/);
  assert.equal(f.calls.length, 0);
  const root = withMmm();
  const fails = [];
  startMmm({ target: '96', root, spawnImpl: f.impl, platform: 'linux', onFail: (t) => fails.push(t) });
  fs.writeFileSync(path.join(root, 'data', 'reset.log'), '[2026-01-01 10:00:00] pull request 96 not found on GitHub: the bot keeps running the current version\n');
  f.calls[0].c.emit('exit', 31);
  assert.equal(fails.length, 1);
  assert.match(fails[0], /\/reset 96 failed\. The bot keeps running/);
  assert.match(fails[0], /not found on GitHub/);
  assert.ok(!fs.existsSync(path.join(root, 'data', 'reset.json')));
});

// the real script, in a folder whose "origin" is a local bare repository that has pull request 7 only
function scriptFolder() {
  const root = tmp();
  const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
  git('init', '-q'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x');
  const bare = path.join(root, 'origin.git');
  execFileSync('git', ['init', '-q', '--bare', bare]);
  git('remote', 'add', 'origin', bare);
  git('push', '-q', 'origin', 'HEAD:refs/pull/7/head');
  fs.writeFileSync(path.join(root, 'MMM.sh'), '#!/bin/sh\necho "fake MMM $1 $2"\necho "$1 $2" > ran.txt\n');
  return root;
}
function runScript(root, target) {
  return new Promise((done) => {
    const log = path.join(root, 'reset.log');
    const c = spawn('bash', ['-c', MMM_SCRIPT], { cwd: root, env: { ...process.env, MMM_TARGET: target, MMM_LOG: log, DELAY: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('exit', (code) => setTimeout(() => done({ code, out, log: fs.readFileSync(log, 'utf8') }), 100)); // tee flushes last
  });
}

test('the script: runs MMM.sh start <target>, its output both on the terminal and in the log', { skip: process.platform === 'win32' }, async () => {
  const root = scriptFolder();
  const r = await runScript(root, '7');
  assert.equal(r.code, 0);
  assert.equal(fs.readFileSync(path.join(root, 'ran.txt'), 'utf8').trim(), 'start 7');
  assert.match(r.out, /fake MMM start 7/, 'on the terminal');
  assert.match(r.log, /MMM\.sh start 7/);
  assert.match(r.log, /fake MMM start 7/, 'in the log');
  const m = await runScript(root, 'main');
  assert.equal(m.code, 0);
  assert.equal(fs.readFileSync(path.join(root, 'ran.txt'), 'utf8').trim(), 'start main');
});

test('the script: lastpr runs MMM.sh start <the highest pull request number>', { skip: process.platform === 'win32' }, async () => {
  const root = scriptFolder();
  const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
  git('push', '-q', 'origin', 'HEAD:refs/pull/12/head');
  git('push', '-q', 'origin', 'HEAD:refs/pull/9/head'); // 12 > 9 > 7: by number, not by text
  const r = await runScript(root, 'lastpr');
  assert.equal(r.code, 0);
  assert.equal(fs.readFileSync(path.join(root, 'ran.txt'), 'utf8').trim(), 'start 12');
  assert.match(r.log, /last pull request: 12/);
});

test('the script: lastpr with no pull request on GitHub stops before MMM.sh runs', { skip: process.platform === 'win32' }, async () => {
  const root = scriptFolder();
  execFileSync('git', ['push', '-q', 'origin', ':refs/pull/7/head'], { cwd: root, stdio: 'ignore' });
  const r = await runScript(root, 'lastpr');
  assert.equal(r.code, 32);
  assert.ok(!fs.existsSync(path.join(root, 'ran.txt')));
  assert.match(r.log, /no pull request found on GitHub: the bot keeps running/);
});

test('the script: a pull request GitHub does not have stops before MMM.sh runs', { skip: process.platform === 'win32' }, async () => {
  const root = scriptFolder();
  const r = await runScript(root, '8');
  assert.equal(r.code, 31);
  assert.ok(!fs.existsSync(path.join(root, 'ran.txt')), 'MMM.sh (and its npm run stop) never ran');
  assert.match(r.log, /pull request 8 not found on GitHub: the bot keeps running/);
});
