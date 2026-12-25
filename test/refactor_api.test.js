// Refactor check (core + plugins): a demo server must answer the main API calls with the same structure
// (keys and value types) before and after each step of the refactor. Demo prices move at random, so the
// values themselves are not compared, except the ones that do not depend on prices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { matchSnapshot, shapeOf, withoutOpenSessionFields } from './refactor/snapshot.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'refactor-api-'));

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

let server;
let base;
test.before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['src/server.js'], {
    cwd: ROOT,
    env: { ...process.env, DEMO: 'true', PORT: String(port), HOST: '127.0.0.1', ASSET_STORE: path.join(tmp, 'assets.json'), ASSETS: 'binance:BTC/USDT,alpaca:AAPL', BEHAVIOR: 'signals', NEWS_ENABLED: '', TELEGRAM_BOT_TOKEN: '', SMTP_HOST: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  server.stdout.on('data', (d) => { out += d; });
  server.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${base}/api/status`); if (r.ok && (await r.json()).running) return; } catch { /* not yet */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error(`demo server did not start:\n${out}`);
});
test.after(() => { server?.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); });

const get = async (p) => { const r = await fetch(base + p); assert.equal(r.status, 200, p); return r.json(); };
const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };

test('refactor baseline: main API responses keep their structure', async () => {
  // one open position and one finished trade, so the lists are not empty
  assert.equal((await post('/api/open', { symbol: 'binance:ETH/USDT', value: 100 })).status, 400); // not watched
  assert.equal((await post('/api/open', { symbol: 'binance:BTC/USDT', value: 300, stopLossPct: 0.5, takeProfitPct: 0.5 })).status, 200);
  assert.equal((await post('/api/close', { symbol: 'binance:BTC/USDT' })).status, 200);
  assert.equal((await post('/api/open', { symbol: 'alpaca:AAPL', value: 200, stopLossPct: 0.5, takeProfitPct: 0.5 })).status, 200);

  const shapes = {};
  for (const p of ['/api/status', '/api/settings', '/api/config', '/api/connections', '/api/trades', '/api/secrets', '/api/equity', '/api/news', '/api/calendar', '/api/pending', '/api/daily-summary', '/api/markets']) {
    const body = await get(p);
    if (p === '/api/status') {
      // lists whose length depends on random demo prices: keep only their item structure when present
      for (const k of ['pending', 'signals', 'calendarLog']) if (Array.isArray(body[k])) body[k] = [];
    }
    shapes[p] = shapeOf(withoutOpenSessionFields(body)); // same shape in and out of trading hours
  }
  matchSnapshot('api-shapes', shapes);

  // values that do not depend on prices
  const settings = await get('/api/settings');
  const config = await get('/api/config');
  matchSnapshot('api-settings', settings);
  matchSnapshot('api-config-keys', Object.keys(config).sort());
});

test('plugins tab API: GET /api/plugins lists every plugin; bad switches are refused and write nothing', async () => {
  const d = await get('/api/plugins');
  assert.ok(Array.isArray(d.plugins) && Array.isArray(d.off));
  for (const p of d.plugins) assert.equal(d.available.find(a => a.name === p.name)?.loaded, true, `${p.name} is listed as loaded`);
  for (const { currency, ...a } of d.available) assert.deepEqual(Object.keys(a).sort(), ['description', 'enabledByDefault', 'env', 'group', 'loaded', 'name', 'needs', 'next', 'nextReason', 'saved', 'version']);
  assert.deepEqual(d.available.filter((a) => a.currency).map((a) => [a.name, a.currency]), [['currency-dollar', 'USD'], ['currency-euro', 'EUR']]); // only the currency switches carry one
  // only refused requests here: a real switch would write the bot folder's plugins.json (tested in plugins_choices)
  const file = path.join(ROOT, 'plugins.json');
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const bad = await post('/api/plugins/paper-reset', { enabled: 'yes' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.message, /true or false/);
  const unknown = await post('/api/plugins/nobody', { enabled: true });
  assert.equal(unknown.status, 400);
  assert.match(unknown.body.message, /no plugin called/);
  assert.equal(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null, before);
});

test('POST /api/positions/signals: a position\'s own reactions are saved, bad ones refused', async () => {
  const ok = await post('/api/positions/signals', { symbol: 'alpaca:AAPL', signals: { sharpDrop: 'sell' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(ok.body.signals, { sharpDrop: 'sell' });
  const status = await get('/api/status');
  assert.deepEqual(status.positions.find((p) => p.symbol === 'alpaca:AAPL').signals, { sharpDrop: 'sell' });
  const bad = await post('/api/positions/signals', { symbol: 'alpaca:AAPL', signals: { sharpDrop: 'maybe' } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.message, /must be one of/);
  assert.equal((await post('/api/positions/signals', { symbol: 'binance:ETH/USDT', signals: {} })).status, 400, 'no position');
  assert.deepEqual((await post('/api/positions/signals', { symbol: 'alpaca:AAPL', signals: {} })).body.signals, {}, 'cleared');
});
