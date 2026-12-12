// Saved keys since 2.4.0: only real-money keys (a name with LIVE_) sit behind the master password
// (src/secrets/store.js); every other key is in src/secrets/localStore.js and is in use right after a start.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DEMO = 'true';
process.env.ASSET_STORE = path.join(os.tmpdir(), `assets-keyring-${process.pid}.json`);

const { SecretStore } = await import('../src/secrets/store.js');
const { LocalStore } = await import('../src/secrets/localStore.js');
const { KeyRing, isRealMoney } = await import('../src/secrets/keyRing.js');
const secrets = await import('../src/secrets/index.js');
const { addService, allServices } = await import('../src/secrets/catalog.js');
const { isRealMoneyKey } = await import('../client/src/components/config/realMoney.js');

const FAST = { N: 2 ** 10, r: 8, p: 1 }; // quick key derivation for tests only
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'keyring-'));
const ring = (dir) => new KeyRing({
  master: new SecretStore({ file: path.join(dir, 'secrets.enc.json'), kdf: FAST }),
  local: new LocalStore({ file: path.join(dir, 'secrets.local.json') }),
});

test('isRealMoney: every name with LIVE_ (start or after _), nothing else; the dashboard copy agrees on every field', () => {
  for (const n of ['LIVE_BINANCE_API_KEY', 'ALPACA_LIVE_API_KEY', 'ETORO_LIVE_USER_KEY', 'SAXO_LIVE_TOKENS', 'WEBULL_LIVE_APP_SECRET']) assert.equal(isRealMoney(n), true, n);
  for (const n of ['ALPACA_API_KEY', 'ETORO_API_KEY', 'TELEGRAM_BOT_TOKEN', 'SAXO_SIM_TOKENS', 'OLIVE_KEY', 'DELIVERED_KEY', 'LIVE']) assert.equal(isRealMoney(n), false, n);
  for (const f of allServices().flatMap(s => s.fields)) assert.equal(isRealMoneyKey(f.env), isRealMoney(f.env), f.env);
});

test('local store: round trip after a restart, values not readable in the file, files only for the user', () => {
  const dir = tmp();
  const file = path.join(dir, 'secrets.local.json');
  const a = new LocalStore({ file });
  a.set('ETORO_API_KEY', 'demo-key-0123456789');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('demo-key-0123456789'));
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.join(dir, 'secrets.local.key')).mode & 0o777, 0o600);
  }
  const b = new LocalStore({ file });
  assert.equal(b.get('ETORO_API_KEY'), 'demo-key-0123456789');
  assert.equal(b.delete('ETORO_API_KEY'), true);
  assert.equal(new LocalStore({ file }).has('ETORO_API_KEY'), false);
});

test('local store: a changed file or a missing key file is an error, and nothing is saved over it', () => {
  const dir = tmp();
  const file = path.join(dir, 'secrets.local.json');
  new LocalStore({ file }).set('A_KEY', 'one');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.data = Buffer.from('tampered').toString('base64');
  fs.writeFileSync(file, JSON.stringify(doc));
  const broken = new LocalStore({ file });
  assert.match(broken.error, /cannot be read/);
  assert.throws(() => broken.set('A_KEY', 'two'), /Move .* away/);

  fs.rmSync(path.join(dir, 'secrets.local.key'));
  assert.match(new LocalStore({ file }).error, /is missing/);
});

test('local store: memory only with no file (demo mode), nothing written', () => {
  const s = new LocalStore({ file: null });
  s.set('A_KEY', 'x');
  assert.equal(s.memoryOnly, true);
  assert.equal(s.get('A_KEY'), 'x');
});

test('key ring: other keys save without a master password; real-money keys need one and wait for the unlock', () => {
  const dir = tmp();
  const r = ring(dir);
  r.set('ETORO_API_KEY', 'demo');
  assert.throws(() => r.set('ETORO_LIVE_API_KEY', 'real'), /need a master password/);
  r.create('correct horse battery');
  r.set('ETORO_LIVE_API_KEY', 'real');
  assert.deepEqual(r.names().sort(), ['ETORO_API_KEY', 'ETORO_LIVE_API_KEY']);

  // after a restart: the demo key is there at once, the real-money one only after the unlock
  const again = ring(dir);
  assert.equal(again.state, 'locked');
  assert.equal(again.get('ETORO_API_KEY'), 'demo');
  assert.equal(again.has('ETORO_LIVE_API_KEY'), false);
  assert.deepEqual(again.names(), ['ETORO_API_KEY']);
  assert.throws(() => again.set('ETORO_LIVE_API_KEY', 'x'), /locked: enter the master password/);
  again.unlock('correct horse battery');
  assert.equal(again.get('ETORO_LIVE_API_KEY'), 'real');
  assert.equal(again.delete('ETORO_LIVE_API_KEY'), true);
});

test('key ring: the first unlock moves keys saved by an older version out of the master file, once', () => {
  const dir = tmp();
  const old = new SecretStore({ file: path.join(dir, 'secrets.enc.json'), kdf: FAST });
  old.create('correct horse battery');
  old.set('ALPACA_API_KEY', 'paper');
  old.set('ALPACA_LIVE_API_KEY', 'real');

  const r = ring(dir);
  assert.equal(r.has('ALPACA_API_KEY'), false); // still in the locked file
  assert.deepEqual(r.unlock('correct horse battery'), ['ALPACA_API_KEY']);
  assert.equal(r.get('ALPACA_API_KEY'), 'paper');

  const later = ring(dir); // next start: the paper key needs no unlock any more
  assert.equal(later.get('ALPACA_API_KEY'), 'paper');
  assert.deepEqual(later.unlock('correct horse battery'), []);
  assert.equal(later.get('ALPACA_LIVE_API_KEY'), 'real');
});

test('secrets: saved keys are in use at start without an unlock, plugin cards too (applySavedKeys)', (t) => {
  const dir = tmp();
  const local = new LocalStore({ file: path.join(dir, 'secrets.local.json') });
  local.set('ALPACA_API_KEY', 'pk-saved-0123456789');
  local.set('KEYRING_PLUGIN_KEY', 'plugin-saved-0123456789');
  t.after(() => { secrets.resetSecretsForTests(); delete process.env.KEYRING_PLUGIN_KEY; });

  secrets.resetSecretsForTests();
  secrets.initSecrets({ file: path.join(dir, 'secrets.enc.json'), demo: false, kdf: FAST });
  assert.equal(process.env.ALPACA_API_KEY, 'pk-saved-0123456789');
  assert.equal(process.env.KEYRING_PLUGIN_KEY, undefined); // its card is not known yet: the plugins load later

  addService({ id: 'keyring-plugin', name: 'Test plugin', fields: [{ env: 'KEYRING_PLUGIN_KEY', label: 'Key', secret: true }] });
  secrets.applySavedKeys();
  assert.equal(process.env.KEYRING_PLUGIN_KEY, 'plugin-saved-0123456789');
});
