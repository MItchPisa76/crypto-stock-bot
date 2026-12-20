// What a public bot of the accounts gateway (guests.js) asks of the core: PLUGINS_LOCKED=true refuses switching
// plugins (plugins.json is shared by every bot of the folder), LOG_FILES=off writes nothing to logs/.
// A demo server on a free port and a logger in an empty folder; no network, no keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'public-bot-'));
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

let server;
let base;
test.before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['src/server.js'], {
    cwd: ROOT,
    env: {
      ...process.env, DEMO: 'true', PORT: String(port), HOST: '127.0.0.1', DATA_DIR: path.join(tmp, 'data'), ASSET_STORE: path.join(tmp, 'assets.json'),
      ASSETS: 'binance:BTC/USDT', NEWS_ENABLED: '', TELEGRAM_BOT_TOKEN: '', SMTP_HOST: '', PLUGINS_LOCKED: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  server.stdout.on('data', (d) => { out += d; });
  server.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/status`)).ok) return; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`demo server did not start:\n${out}`);
});
test.after(() => { server?.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); });

test('PLUGINS_LOCKED=true: a plugin cannot be switched on or off; the list still answers', async () => {
  const before = fs.existsSync(path.join(ROOT, 'plugins.json')) ? fs.readFileSync(path.join(ROOT, 'plugins.json'), 'utf8') : null;
  const r = await fetch(`${base}/api/plugins/chart-line`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
  assert.equal(r.status, 403);
  assert.match((await r.json()).message, /cannot be switched/);
  const after = fs.existsSync(path.join(ROOT, 'plugins.json')) ? fs.readFileSync(path.join(ROOT, 'plugins.json'), 'utf8') : null;
  assert.equal(after, before, 'plugins.json untouched');
  assert.equal((await fetch(`${base}/api/plugins`)).status, 200);
});

test('LOG_FILES=off: the logger writes no logs/ folder; without it the files are there', () => {
  const run = (dir, env) => execFileSync(process.execPath, ['--input-type=module', '-e',
    `const { default: logger } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'src/logger.js')).href)}); logger.error('x'); await new Promise((r) => setTimeout(r, 200));`,
  ], { cwd: dir, env: { ...process.env, ...env }, stdio: 'ignore' });
  const off = fs.mkdtempSync(path.join(tmp, 'off-'));
  run(off, { LOG_FILES: 'off' });
  assert.equal(fs.existsSync(path.join(off, 'logs')), false);
  const on = fs.mkdtempSync(path.join(tmp, 'on-'));
  run(on, { LOG_FILES: '' });
  assert.ok(fs.existsSync(path.join(on, 'logs')));
});
