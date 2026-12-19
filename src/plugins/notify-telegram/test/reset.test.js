import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-reset-${process.pid}.json`);

const { startReset, afterReset, SCRIPT, clean } = await import('../update.js');
const { handleCommand } = await import('../telegramCommands.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'reset-'));
function fakeSpawn() {
  const calls = [];
  const impl = (cmd, args, opts) => { const c = new EventEmitter(); c.unref = () => {}; calls.push({ cmd, args, opts, c }); return c; };
  return { calls, impl };
}

test('/reset asks for /confirm, then starts the update', async () => {
  let started = 0;
  const ctx = { pending: null, startReset: () => { started++; return 'Updating in 5 seconds'; } };
  const ask = await handleCommand('/reset', { openPositions: () => [{ live: true }] }, ctx); // one real-money position
  assert.match(ask, /git pull, npm install, cd client, npm install, cd \.\., npm start/);
  assert.match(ask, /real-money position keeps its stop-loss/);
  assert.equal(started, 0);
  assert.equal(await handleCommand('/confirm', {}, ctx), 'Updating in 5 seconds');
  assert.equal(started, 1);
  await handleCommand('/update', { openPositions: () => [] }, ctx);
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

// A clone with one new commit upstream, a fake npm that records its calls, and helpers to run the real script.
function sandbox() {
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
  fs.mkdirSync(path.join(work, 'scripts'));
  fs.mkdirSync(path.join(work, 'src'));
  fs.writeFileSync(path.join(seed, 'a.txt'), '2');
  git(seed, 'commit', '-qam', 'two'); git(seed, 'push', '-q', 'origin', 'HEAD');
  // like the real bot: src/server.js listens on the port; scripts/run.js starts it and stops it on SIGTERM
  fs.writeFileSync(path.join(work, 'src', 'server.js'), "const s=require('net').createServer();s.listen(Number(process.argv[2]),'127.0.0.1',()=>{require('fs').writeFileSync(process.argv[3],String(process.pid))});process.on('SIGTERM',()=>process.exit(0));");
  fs.writeFileSync(path.join(work, 'scripts', 'run.js'), "const {spawn}=require('child_process');const c=spawn(process.execPath,['src/server.js',...process.argv.slice(2)],{stdio:'inherit'});process.on('SIGTERM',()=>{c.kill();setTimeout(()=>process.exit(0),200)});c.on('exit',()=>process.exit(0));");
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const record = path.join(dir, 'npm-calls.txt');
  fs.writeFileSync(path.join(bin, 'npm'), `#!/usr/bin/env bash\necho "$(basename "$PWD") $*" >> "${record}"\n`, { mode: 0o755 });
  const port = 20000 + Math.floor(Math.random() * 20000);
  const waitFile = async (f) => { for (let i = 0; i < 100 && !fs.existsSync(f); i++) await new Promise(r => setTimeout(r, 50)); return Number(fs.readFileSync(f, 'utf8')); };
  const runScript = (botPid) => new Promise((resolve) => {
    const logFile = path.join(dir, `log-${botPid}.txt`);
    const out = fs.openSync(logFile, 'w');
    const c = spawn('bash', ['-c', SCRIPT], { cwd: work, stdio: ['ignore', out, out], env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, BOT_PID: String(botPid), BOT_PORT: String(port), BOT_HOST: '127.0.0.1', START_ARGS: '-- --demo', DELAY: '0', GIT_TERMINAL_PROMPT: '0' } });
    c.on('exit', (code) => { fs.closeSync(out); resolve({ code, log: fs.readFileSync(logFile, 'utf8') }); });
  });
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const calls = () => (fs.existsSync(record) ? fs.readFileSync(record, 'utf8').trim().split('\n') : []);
  return { dir, work, port, waitFile, runScript, alive, calls };
}

test('the bash script: pulls, installs, stops the whole old npm start and waits for the port before npm start', { skip: process.platform === 'win32' }, async () => {
  const sb = sandbox();
  const runner = spawn(process.execPath, ['scripts/run.js', String(sb.port), path.join(sb.dir, 'bot.pid')], { cwd: sb.work, stdio: 'ignore' });
  const bot = await sb.waitFile(path.join(sb.dir, 'bot.pid'));
  const { code, log } = await sb.runScript(bot);
  assert.equal(code, 0, log);
  assert.equal(fs.readFileSync(path.join(sb.work, 'a.txt'), 'utf8'), '2', 'pulled');
  assert.deepEqual(sb.calls(), ['work install', 'client install', 'work start -- --demo']);
  assert.match(log, new RegExp(`stopping the old bot: npm start \\(pid ${runner.pid}\\) and the bot \\(pid ${bot}\\)`));
  assert.match(log, /old bot stopped, port \d+ free/);
  assert.ok(!sb.alive(bot) && !sb.alive(runner.pid), 'old bot and its npm start are gone');
});

test('the bash script: a leftover copy of the bot on the port is stopped too; another program is left alone', { skip: process.platform === 'win32' || !(() => { try { execFileSync('lsof', ['-v'], { stdio: 'ignore' }); return true; } catch (e) { return e.status !== undefined && e.code !== 'ENOENT'; } })() }, async () => {
  const sb = sandbox();
  // the bot named in /reset is gone already, but another copy of it (same folder) holds the port
  const leftover = spawn(process.execPath, ['src/server.js', String(sb.port), path.join(sb.dir, 'left.pid')], { cwd: sb.work, stdio: 'ignore' });
  await sb.waitFile(path.join(sb.dir, 'left.pid'));
  const gone = spawn('true'); await new Promise(r => gone.on('exit', r));
  let r = await sb.runScript(gone.pid);
  assert.equal(r.code, 0, r.log);
  assert.match(r.log, /still held by an old copy of the bot/);
  assert.ok(!sb.alive(leftover.pid));

  const other = spawn(process.execPath, ['-e', `require('net').createServer().listen(${sb.port},'127.0.0.1');setTimeout(()=>{},60000)`], { stdio: 'ignore' });
  await new Promise(r2 => setTimeout(r2, 500));
  r = await sb.runScript(gone.pid);
  other.kill();
  assert.equal(r.code, 21, r.log);
  assert.match(r.log, /used by another program .* left alone/);
  assert.match(r.log, /still in use, so npm start would fail/);
  assert.equal(sb.calls().filter(c => c.includes('start')).length, 1, 'no npm start the second time');
});

test('started by npm start: /reset asks npm start for the update, a failure comes back to Telegram', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.git'));
  const sent = [];
  let listener = null;
  const parent = { send: (m) => sent.push(m), on: (fn) => { listener = fn; } };
  const f = fakeSpawn();
  const fails = [];
  const reply = startReset({ root, parent, spawnImpl: f.impl, platform: 'win32', onFail: (t) => fails.push(t) });
  assert.match(reply, /Updating now in the terminal where npm start runs/);
  assert.deepEqual(sent, [{ type: 'update' }]);
  assert.equal(f.calls.length, 0, 'no bash script; works on Windows too');
  assert.ok(fs.existsSync(path.join(root, 'data', 'reset.json')));
  assert.match(startReset({ root, parent }), /already running/);
  listener({ type: 'update-failed', step: 'npm install', tail: 'npm ERR! https://me:ghp_secret@registry.example/x' });
  assert.equal(fails.length, 1);
  assert.match(fails[0], /Update failed at npm install\. The bot keeps running the current version/);
  assert.doesNotMatch(fails[0], /ghp_secret/);
  assert.ok(!fs.existsSync(path.join(root, 'data', 'reset.json')), 'no "restarted" message after a failure');
  assert.match(startReset({ root, parent, onFail: (t) => fails.push(t) }), /Updating now/, 'can ask again');
  assert.match(startReset({ root: tmp(), parent }), /not a git clone/);
});

test('afterReset lists the steps npm start wrote into the marker', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, 'data', 'reset.json'), JSON.stringify({ at: Date.now(), steps: ['- git pull', '  Updating 1a2b..3c4d', '- build the dashboard'] }));
  fs.writeFileSync(path.join(root, 'data', 'reset.log'), '[2026-01-01 10:00:00] old log line\n');
  const msg = afterReset({ root, version: '1.0.0' });
  assert.match(msg, /version 1\.0\.0\.\n- git pull\n  Updating 1a2b\.\.3c4d\n- build the dashboard$/);
  assert.doesNotMatch(msg, /old log line/);
});

test('/reset is off inside an account bot (accounts plugin): nothing is asked or started', async () => {
  const ctx = { accountEmail: 'a@x.com', startReset: () => { throw new Error('must not start'); } };
  for (const text of ['/reset', '/update', '/reset main']) {
    assert.match(await handleCommand(text, { openPositions: () => [] }, ctx), /one account of several, so \/reset is off/);
  }
  assert.ok(!ctx.pending); // nothing waits for /confirm
});
