// An /api address that no route answers gets a JSON 404, not the dashboard page; other addresses still get the
// dashboard (so a page reload on any view works). A demo server on a free port, no network, no keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'api-404-'));
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

let server;
let base;
test.before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['src/server.js'], {
    cwd: ROOT,
    env: { ...process.env, DEMO: 'true', PORT: String(port), HOST: '127.0.0.1', ASSET_STORE: path.join(tmp, 'assets.json'), ASSETS: 'binance:BTC/USDT', NEWS_ENABLED: '', TELEGRAM_BOT_TOKEN: '', SMTP_HOST: '' },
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

test('an unknown /api address answers 404 in JSON', async () => {
  for (const [method, p] of [['GET', '/api/nope'], ['GET', '/api/status/extra'], ['POST', '/api/nope']]) {
    const r = await fetch(base + p, { method });
    assert.equal(r.status, 404, `${method} ${p}`);
    assert.match(r.headers.get('content-type'), /json/);
    const body = await r.json();
    assert.equal(body.success, false);
    assert.match(body.message, /Unknown address/);
  }
});

test('known API routes, plugin routes and the dashboard pages still answer', async () => {
  assert.equal((await fetch(`${base}/api/status`)).status, 200);
  assert.equal((await fetch(`${base}/api/plugins`)).status, 200);
  assert.equal((await fetch(`${base}/api/asset-ratings`)).status, 200, 'a plugin route (asset-ratings)');
  assert.equal((await fetch(`${base}/api/secrets`)).status, 200, 'the secrets router');
  for (const p of ['/', '/portfolio']) {
    const r = await fetch(base + p);
    // the dashboard page when it is built; without a build Express answers 404 for the missing file, never JSON
    assert.ok(!/json/.test(r.headers.get('content-type') || ''), p);
  }
});
