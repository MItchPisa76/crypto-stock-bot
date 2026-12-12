import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-secrets-${process.pid}.json`);
delete process.env.DASHBOARD_TOKEN;
delete process.env.ALPACA_API_KEY;
delete process.env.TELEGRAM_BOT_TOKEN;

const { default: express } = await import('express');
const { SecretStore, WrongPasswordError } = await import('../src/secrets/store.js');
const { redact, registerSecret, clearSecrets } = await import('../src/secrets/redact.js');
const secrets = await import('../src/secrets/index.js');
const { secretsRouter, rateLimit } = await import('../src/secrets/routes.js');
const { testService } = await import('../src/secrets/testers.js');
const { default: config } = await import('../src/config.js');
const { default: logger } = await import('../src/logger.js');
const { LiveDesk } = await import('../src/live/liveDesk.js');

const FAST = { N: 2 ** 10, r: 8, p: 1 }; // quick key derivation for tests only
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'secrets-'));
const SECRET = 'sk-test-0123456789abcdefXYZ';

test('store: round trip, nothing readable in the file, new IV on every save', () => {
  const file = path.join(tmp(), 'secrets.enc.json');
  const s = new SecretStore({ file, kdf: FAST });
  assert.equal(s.state, 'none');
  assert.throws(() => s.create('short'), /at least 10/);
  s.create('correct horse battery');
  s.set('ANTHROPIC_API_KEY', SECRET);
  const first = fs.readFileSync(file, 'utf8');
  assert.ok(!first.includes(SECRET));
  assert.ok(!first.includes('ANTHROPIC_API_KEY'));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  s.set('ANTHROPIC_API_KEY', SECRET);
  assert.notEqual(JSON.parse(fs.readFileSync(file, 'utf8')).iv, JSON.parse(first).iv);

  const again = new SecretStore({ file });
  assert.equal(again.state, 'locked');
  assert.throws(() => again.set('X', 'y'), /locked/);
  again.unlock('correct horse battery');
  assert.equal(again.get('ANTHROPIC_API_KEY'), SECRET);
  again.lock();
  assert.equal(again.get('ANTHROPIC_API_KEY'), undefined);
});

test('store: wrong password and any change to the file are refused', () => {
  const file = path.join(tmp(), 'secrets.enc.json');
  const s = new SecretStore({ file, kdf: FAST });
  s.create('correct horse battery');
  s.set('A', 'value-one');
  assert.throws(() => new SecretStore({ file }).unlock('wrong password!!'), WrongPasswordError);

  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const flip = (b64) => { const b = Buffer.from(b64, 'base64'); b[0] ^= 1; return b.toString('base64'); };
  for (const change of [{ data: flip(doc.data) }, { tag: flip(doc.tag) }, { iv: flip(doc.iv) }, { salt: flip(doc.salt) }, { p: 2 }]) {
    fs.writeFileSync(file, JSON.stringify({ ...doc, ...change }));
    assert.throws(() => new SecretStore({ file }).unlock('correct horse battery'), WrongPasswordError, JSON.stringify(Object.keys(change)));
  }
  fs.writeFileSync(file, JSON.stringify({ ...doc, N: 2 ** 30 }));
  assert.throws(() => new SecretStore({ file }).unlock('correct horse battery'), /unsafe/);
  fs.writeFileSync(file, JSON.stringify(doc));
  const ok = new SecretStore({ file });
  ok.unlock('correct horse battery');
  assert.equal(ok.get('A'), 'value-one');
});

test('redaction: known secrets never reach log lines or text', async () => {
  clearSecrets();
  registerSecret(SECRET);
  registerSecret('abc'); // too short to register
  assert.equal(redact(`key=${SECRET} done`), 'key=[hidden] done');
  assert.equal(redact('abc'), 'abc');
  const lines = [];
  const { Writable } = await import('node:stream');
  const { default: winston } = await import('winston');
  const sink = new winston.transports.Stream({ stream: new Writable({ write(c, e, cb) { lines.push(String(c)); cb(); } }) });
  logger.add(sink);
  logger.error(`request failed with ${SECRET}`);
  logger.error(new Error(`boom ${SECRET}`));
  logger.remove(sink);
  assert.ok(lines.length >= 2);
  for (const l of lines) assert.ok(!l.includes(SECRET), l);
});

// ---------- the API ----------

function fakeTrader() {
  const live = new LiveDesk({ opts: { enabled: false, sandbox: false, maxOrder: 50, maxDailyLoss: 25, maxPositions: 2 } });
  return { live, setVenueLive: (v, on, confirm) => { if (on && confirm !== v) throw new Error(`Type ${v}`); live.setVenueLive(v, on); } };
}

async function server({ host = '127.0.0.1', demo = false, file, envFile, testers = {} } = {}) {
  secrets.resetSecretsForTests();
  secrets.initSecrets({ file: file || path.join(tmp(), 'secrets.enc.json'), demo, kdf: FAST });
  const app = express();
  app.use(express.json());
  const applied = [];
  const api = secretsRouter({ trader: fakeTrader(), testers, host, demo, envFile, allowedOrigins: ['http://localhost:3000'], onApplied: (n) => applied.push(...n) });
  api.markStarted();
  app.use('/api', api.router);
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, p, body, headers = {}) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text) };
  };
  return { call, applied, close: () => new Promise(r => srv.close(r)) };
}

test('api: create, save is write-only, source and masking, remove brings .env back', async (t) => {
  config.server.token = '';
  process.env.TELEGRAM_BOT_TOKEN = '123456:from-dot-env-token';
  const s = await server();
  t.after(() => { s.close(); secrets.resetSecretsForTests(); delete process.env.TELEGRAM_BOT_TOKEN; });

  let r = await s.call('GET', '/api/secrets');
  assert.equal(r.json.state, 'none');
  const tg = () => r.json.services.find(x => x.id === 'telegram').fields.find(f => f.env === 'TELEGRAM_BOT_TOKEN');
  assert.equal(tg().source, 'env');
  assert.ok(!r.text.includes('from-dot-env-token'));

  // real-money keys still need the master password; the others no longer do (keyRing.js)
  r = await s.call('POST', '/api/secrets/save', { env: 'ALPACA_LIVE_API_KEY', value: SECRET });
  assert.equal(r.status, 400);
  assert.match(r.json.message, /master password/);

  r = await s.call('POST', '/api/secrets/create', { password: 'correct horse battery', confirm: 'different' });
  assert.match(r.json.message, /not the same/);
  r = await s.call('POST', '/api/secrets/create', { password: 'correct horse battery', confirm: 'correct horse battery' });
  assert.equal(r.json.state, 'unlocked');

  r = await s.call('POST', '/api/secrets/save', { env: 'ANTHROPIC_API_KEY', value: SECRET });
  assert.equal(r.json.success, true);
  assert.equal(r.json.field.masked, '••••fXYZ');
  assert.equal(r.json.field.source, 'saved');
  assert.ok(!r.text.includes(SECRET));
  assert.equal(process.env.ANTHROPIC_API_KEY, SECRET);
  assert.deepEqual(s.applied, ['ANTHROPIC_API_KEY']);

  r = await s.call('POST', '/api/secrets/save', { env: 'TELEGRAM_BOT_TOKEN', value: '999:saved-here-token' });
  assert.equal(config.telegram.token, '999:saved-here-token'); // config read again
  r = await s.call('GET', '/api/secrets');
  assert.equal(tg().source, 'saved');
  assert.deepEqual(r.json.restartNeeded, ['TELEGRAM_BOT_TOKEN']);
  assert.ok(!r.text.includes(SECRET) && !r.text.includes('saved-here-token'));

  r = await s.call('POST', '/api/secrets/remove', { env: 'TELEGRAM_BOT_TOKEN' });
  assert.equal(r.json.field.source, 'env');
  assert.equal(process.env.TELEGRAM_BOT_TOKEN, '123456:from-dot-env-token');

  // validation
  for (const [body, msg] of [
    [{ env: 'LIVE_TRADING', value: 'true' }, /Unknown setting/],
    [{ env: 'PATH', value: '/tmp' }, /Unknown setting/],
    [{ env: 'SMTP_PASS', value: 'a\nLIVE_TRADING=true' }, /line breaks/],
    [{ env: 'SMTP_PORT', value: 'abc' }, /whole number/],
    [{ env: 'OANDA_ENV', value: 'prod' }, /practice, live/],
    [{ env: 'SMTP_PASS', value: 42 }, /must be text/],
    [{ env: 'SMTP_PASS', value: '   ' }, /empty/],
  ]) {
    r = await s.call('POST', '/api/secrets/save', body);
    assert.equal(r.status, 400);
    assert.match(r.json.message, msg);
  }
});

test('api: unlock with the right password only; values are applied after unlock', async (t) => {
  const file = path.join(tmp(), 'secrets.enc.json');
  const pre = new SecretStore({ file, kdf: FAST });
  pre.create('correct horse battery');
  pre.set('ANTHROPIC_API_KEY', SECRET);
  delete process.env.ANTHROPIC_API_KEY;
  const s = await server({ file });
  t.after(() => { s.close(); secrets.resetSecretsForTests(); });
  let r = await s.call('GET', '/api/secrets');
  assert.equal(r.json.state, 'locked');
  r = await s.call('POST', '/api/secrets/unlock', { password: 'nope nope nope' });
  assert.equal(r.status, 401);
  assert.equal(process.env.ANTHROPIC_API_KEY, undefined);
  r = await s.call('POST', '/api/secrets/unlock', { password: 'correct horse battery' });
  assert.equal(r.json.state, 'unlocked');
  assert.equal(process.env.ANTHROPIC_API_KEY, SECRET);
  assert.ok(!r.text.includes(SECRET));
  const f = r.json.services.find(x => x.id === 'anthropic').fields[0];
  assert.equal(f.source, 'saved');
  assert.equal(f.value, undefined);
});

test('api: token, origin check, JSON only, remote host without token, rate limit', async (t) => {
  const s = await server();
  t.after(() => { s.close(); secrets.resetSecretsForTests(); config.server.token = ''; });
  await s.call('POST', '/api/secrets/create', { password: 'correct horse battery', confirm: 'correct horse battery' });

  let r = await s.call('POST', '/api/secrets/save', { env: 'SMTP_PASS', value: 'abcdefghijkl' }, { Origin: 'http://evil.example' });
  assert.equal(r.status, 403);
  r = await s.call('POST', '/api/secrets/save', { env: 'SMTP_PASS', value: 'abcdefghijkl' }, { 'Sec-Fetch-Site': 'cross-site' });
  assert.equal(r.status, 403);
  r = await s.call('POST', '/api/secrets/save', { env: 'SMTP_PASS', value: 'abcdefghijkl' }, { Origin: 'http://localhost:3000' });
  assert.equal(r.status, 200);

  config.server.token = 'dashboard-token-123';
  r = await s.call('GET', '/api/secrets');
  assert.equal(r.status, 401);
  r = await s.call('POST', '/api/secrets/save', { env: 'SMTP_PASS', value: 'abcdefghijkl' }, { 'X-Auth-Token': 'wrong' });
  assert.equal(r.status, 401);
  r = await s.call('POST', '/api/secrets/save', { env: 'SMTP_PASS', value: 'abcdefghijkl' }, { 'X-Auth-Token': 'dashboard-token-123' });
  assert.equal(r.status, 200);
  config.server.token = '';

  const remote = await server({ host: '0.0.0.0' });
  t.after(() => remote.close());
  r = await remote.call('POST', '/api/secrets/create', { password: 'correct horse battery', confirm: 'correct horse battery' });
  assert.equal(r.status, 403);
  assert.match(r.json.message, /DASHBOARD_TOKEN/);
  r = await remote.call('GET', '/api/secrets');
  assert.equal(r.json.canSave, false);

  let now = 0;
  const limit = rateLimit({ max: 2, now: () => now });
  const out = [];
  const res = { set() {}, status(c) { out.push(c); return { json() {} }; } };
  for (let i = 0; i < 3; i++) limit({ ip: 'a' }, res, () => out.push('ok'));
  assert.deepEqual(out, ['ok', 'ok', 429]);
  now = 61_000;
  limit({ ip: 'a' }, res, () => out.push('ok'));
  assert.equal(out.at(-1), 'ok');
});

test('api: a plain form post (not JSON) is refused', async (t) => {
  const s = await server();
  t.after(() => { s.close(); secrets.resetSecretsForTests(); });
  const r = await s.call('POST', '/api/secrets/create', undefined, { 'Content-Type': 'application/x-www-form-urlencoded' });
  assert.equal(r.status, 415);
});

test('api: export to .env needs EXPORT, keeps other lines, replaces old values', async (t) => {
  const dir = tmp();
  const envFile = path.join(dir, '.env');
  fs.writeFileSync(envFile, 'LIVE_TRADING=false\nSMTP_PASS=old\n');
  const s = await server({ envFile });
  t.after(() => { s.close(); secrets.resetSecretsForTests(); });
  await s.call('POST', '/api/secrets/create', { password: 'correct horse battery', confirm: 'correct horse battery' });
  await s.call('POST', '/api/secrets/save', { env: 'SMTP_PASS', value: 'new pass with "quotes"' });
  let r = await s.call('POST', '/api/secrets/export', { confirm: 'yes' });
  assert.match(r.json.message, /Type EXPORT/);
  r = await s.call('POST', '/api/secrets/export', { confirm: 'EXPORT' });
  assert.deepEqual(r.json.names, ['SMTP_PASS']);
  assert.ok(!r.text.includes('new pass'));
  const text = fs.readFileSync(envFile, 'utf8');
  assert.match(text, /^LIVE_TRADING=false$/m);
  assert.ok(!/SMTP_PASS=old/.test(text));
  assert.match(text, /^SMTP_PASS="new pass with \\"quotes\\""$/m);
});

test('api: platform switch needs LIVE_TRADING and a typed confirmation; LIVE_TRADING cannot be saved', async (t) => {
  const s = await server();
  t.after(() => { s.close(); secrets.resetSecretsForTests(); });
  let r = await s.call('GET', '/api/secrets');
  const binance = r.json.services.find(x => x.id === 'crypto:binance');
  assert.equal(binance.platform.mode, 'paper');
  assert.match(binance.platform.blocked, /LIVE_TRADING=true/);
  assert.ok(!r.json.services.some(x => x.fields.some(f => f.env === 'LIVE_TRADING')));
  r = await s.call('POST', '/api/platforms/live', { venue: 'binance', on: true, confirm: 'binance' });
  assert.equal(r.status, 400);
  assert.match(r.json.message, /LIVE_TRADING/);
  r = await s.call('POST', '/api/platforms/live', { venue: 'binance', on: false });
  assert.equal(r.json.platform.mode, 'paper');
});

test('test connection: demo fakes it, failures are explained without secrets', async () => {
  assert.deepEqual(await testService('alpaca', {}, { demo: true }), { ok: true, detail: 'Demo mode: no real connection was made.' });
  registerSecret(SECRET);
  const testers = {
    telegram: async () => { throw new Error(`HTTP 401: Unauthorized for https://api.telegram.org/bot${SECRET}/getMe`); },
    alpaca: async () => ({ ok: true, detail: 'fine' }),
  };
  const bad = await testService('telegram', testers, { demo: false });
  assert.equal(bad.ok, false);
  assert.equal(bad.detail, 'The server refused the API keys');
  assert.ok(!JSON.stringify(bad).includes(SECRET));
  assert.equal((await testService('alpaca', testers, { demo: false })).ok, true);
  assert.equal((await testService('nothing', testers, { demo: false })).ok, false);
});

test('test connection: the real testers use the values in use and only read', async () => {
  const { makeTesters } = await import('../src/secrets/testers.js');
  const calls = [];
  const fetchFn = async (url, opts) => { calls.push({ url, opts }); return { ok: true, json: async () => ({ is_open: false, result: { username: 'mybot' }, accounts: [{}] }) }; };
  const cfg = { stocks: { apiKey: 'PKID', secret: 'SEC', paper: true }, forex: { token: 'tok', env: 'practice' }, telegram: { token: '1:abc', apiBase: 'https://api.telegram.org' }, crypto: {}, email: {} };
  const t = makeTesters({ fetchFn, cfg, env: {} });
  assert.match((await t.alpaca()).detail, /closed now/);
  assert.equal(calls[0].url, 'https://paper-api.alpaca.markets/v2/clock');
  assert.equal(calls[0].opts.headers['APCA-API-KEY-ID'], 'PKID');
  assert.match((await t.oanda()).detail, /1 account/);
  assert.match((await t.telegram()).detail, /@mybot/);
  assert.ok(calls.every(c => !c.opts?.method || c.opts.method === 'GET'));
  assert.equal((await t.email()).ok, false);
  assert.equal((await t.anthropic()).ok, false);
});
