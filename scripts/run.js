#!/usr/bin/env node
// One command for everything: installs what is missing, builds the dashboard and starts bot + server.
//   npm start            normal run (dashboard at http://localhost:3000)
//   npm start -- --demo  synthetic data, no keys or internet needed
//   npm start -- --open  also open the browser
//   npm run dev          backend restarts on changes + dashboard hot reload (http://localhost:5173)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runUpdate, saveSteps } from './updateSteps.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const client = path.join(root, 'client');
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

if (has('--help') || has('-h')) {
  console.log(`Usage: npm start -- [options]

  --demo    synthetic market data (no keys, no internet)
  --dev     backend auto-restart + dashboard hot reload (opens on :5173)
  --open    open the dashboard in your browser
  --build   rebuild the dashboard even if it looks up to date
  -h        this help

Settings live in .env / bot.config.json (see .env.example).`);
  process.exit(0);
}

const run = (cmd, a, cwd = root) => spawnSync(cmd, a, { cwd, stdio: 'inherit', shell: isWin });
// For the Telegram update: output shown here as usual, or captured (git pull) so Telegram can quote it.
const runStep = (cmd, a, cwd, { capture } = {}) => {
  const r = spawnSync(cmd, a, { cwd, stdio: capture ? 'pipe' : 'inherit', shell: isWin, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  return { status: r.error ? 1 : r.status, output: capture ? `${r.stdout || ''}${r.stderr || ''}${r.error ? r.error.message : ''}` : '' };
};

function newest(dir) {
  let t = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs);
  }
  return t;
}

function step(msg) { console.log(`\n> ${msg}`); }

if (!fs.existsSync(path.join(root, 'node_modules'))) { step('Installing bot dependencies'); if (run(npm, ['install']).status) process.exit(1); }
if (!fs.existsSync(path.join(client, 'node_modules'))) { step('Installing dashboard dependencies'); if (run(npm, ['install'], client).status) process.exit(1); }
if (!fs.existsSync(path.join(root, '.env')) && fs.existsSync(path.join(root, '.env.example')) && !has('--demo')) {
  console.log('\nNo .env found - running with defaults (paper trading). Copy .env.example to .env to change settings.');
}

const dist = path.join(client, 'dist', 'index.html');
const dev = has('--dev');
// plugins' dashboard parts (src/plugins/*/ui) are built into the dashboard too, so a change there also rebuilds it
const sources = () => Math.max(newest(path.join(client, 'src')), newest(path.join(root, 'src', 'plugins')));
if (!dev && (has('--build') || !fs.existsSync(dist) || fs.statSync(dist).mtimeMs < sources())) {
  step('Building the dashboard');
  if (run(npm, ['run', 'build', '--prefix', 'client']).status) process.exit(1);
}

const env = { ...process.env };
if (has('--demo')) env.DEMO = 'true';
const port = env.PORT || '3000';
const children = [];
let restarting = null; // the bot being stopped for an update: its exit starts the new one instead of stopping all
const spawnChild = (cmd, a, cwd, e = env, extra = {}) => {
  const c = spawn(cmd, a, { cwd, env: e, stdio: 'inherit', shell: isWin, ...extra });
  children.push(c);
  c.on('exit', (code) => {
    if (c === restarting) { restarting = null; children.splice(children.indexOf(c), 1); startBot(); return; }
    if (!shuttingDown) { console.log(`\n${a.join(' ')} stopped (code ${code}).`); shutdown(code ?? 1); }
  });
  return c;
};

let shuttingDown = false;
function shutdown(code = 0) {
  shuttingDown = true;
  for (const c of children) { try { c.kill(); } catch { /* already gone */ } }
  setTimeout(() => process.exit(code), 200);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

// A normal run starts the bot with a message channel, so Telegram's /reset can ask for an update here, in this
// terminal: the steps run while the bot keeps trading; only if all worked is the bot stopped (it saves its
// state) and started again. A dev run (--watch) has no channel, so /reset there uses its own script.
function startBot() {
  if (dev) return spawnChild(process.execPath, ['--watch', 'src/server.js'], root);
  const bot = spawnChild(process.execPath, ['src/server.js'], root, { ...env, BOT_RUN_LOOP: '1' }, { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], shell: false });
  bot.on('message', (m) => {
    if (m?.type !== 'update' || shuttingDown) return;
    step('Update asked from Telegram (/reset)');
    const r = runUpdate({ root, npm, run: runStep });
    if (!r.ok) { try { bot.send({ type: 'update-failed', step: r.failed, tail: r.tail }); } catch { /* bot gone */ } return; }
    saveSteps(root, r.lines);
    step('Update done: restarting the bot');
    restarting = bot;
    bot.kill('SIGTERM');
  });
  return bot;
}

step(dev ? 'Starting bot (auto-restart) + dashboard (hot reload)' : 'Starting bot and dashboard');
startBot();
if (dev) spawnChild(npm, ['run', 'dev', '--prefix', 'client'], root);

const url = `http://localhost:${dev ? 5173 : port}`;
console.log(`Dashboard: ${url}   (Ctrl+C stops everything)`);
if (has('--open')) {
  setTimeout(() => {
    const opener = isWin ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    try { spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).unref(); } catch { /* no browser available */ }
  }, 2000);
}
