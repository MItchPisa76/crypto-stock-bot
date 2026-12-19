import fs from 'fs';
import path from 'path';
import config from '../config.js';
import logger from '../logger.js';
import { SecretStore } from './store.js';
import { LocalStore } from './localStore.js';
import { KeyRing } from './keyRing.js';
import { allServices, fieldByEnv, secretEnvNames } from './catalog.js';
import { registerSecret } from './redact.js';
import { dataPath } from '../dataDir.js';

/**
 * Saved settings over .env: a value saved in the Configuration section of the Settings tab beats the same name in .env,
 * and deleting it brings the .env value back. Values are put into process.env (that is where every
 * module already reads its keys) and the credential fields of `config` are read again.
 */
const original = new Map(); // env name -> value before any saved value replaced it (undefined = not set)
const listeners = new Set();
let store = null;

const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };

/** Read the credential fields of `config` again from process.env (the same rules as config.js). */
export function refreshConfig(cfg = config, env = process.env) {
  cfg.crypto.apiKey = env.BINANCE_API_KEY || '';
  cfg.crypto.secret = env.BINANCE_SECRET || '';
  cfg.stocks.apiKey = env.ALPACA_API_KEY || '';
  cfg.stocks.secret = env.ALPACA_SECRET_KEY || '';
  cfg.stocks.feed = env.ALPACA_FEED || 'iex';
  cfg.forex.token = env.OANDA_API_TOKEN || '';
  cfg.forex.env = (env.OANDA_ENV || 'practice').toLowerCase();
  cfg.email.host = env.SMTP_HOST || 'smtp.gmail.com';
  cfg.email.port = num(env.SMTP_PORT, 465);
  cfg.email.user = env.SMTP_USER || '';
  cfg.email.pass = (env.SMTP_PASS || '').replace(/\s+/g, '');
  cfg.email.from = env.EMAIL_FROM || env.SMTP_USER || '';
  cfg.email.to = env.EMAIL_TO || env.SMTP_USER || '';
  cfg.telegram.token = env.TELEGRAM_BOT_TOKEN || '';
  cfg.telegram.chatId = env.TELEGRAM_CHAT_ID || '';
  cfg.server.token = env.DASHBOARD_TOKEN || '';
}

function setEnv(name, value) {
  if (!original.has(name)) original.set(name, process.env[name]);
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

/** Register every secret value known now (from .env or saved) so logs and responses hide it. */
function registerKnown() {
  for (const name of secretEnvNames()) {
    registerSecret(process.env[name]);
    if (original.has(name)) registerSecret(original.get(name));
  }
  if (store) for (const [name, v] of store.entries()) if (fieldByEnv(name)?.secret) registerSecret(v);
}

/** Put every readable saved value into process.env: the local keys from the start, real-money ones once unlocked. */
function applySaved() {
  if (!store) return;
  for (const [name, value] of store.entries()) if (fieldByEnv(name)) setEnv(name, value);
  refreshConfig();
  registerKnown();
}

export function getStore() { return store; }

/**
 * Use the saved keys of services that plugins added after the start (eToro's card comes from its plugin):
 * call it once the plugins have loaded, or their saved keys would wait for the next unlock or save.
 */
export function applySavedKeys() { applySaved(); }

/**
 * Set up the saved keys (keyRing.js): real-money keys in the master-password file, the others in
 * secrets.local.json next to it, in use from the start. Memory only in demo mode (nothing is written).
 */
export function initSecrets({ file = process.env.SECRETS_FILE || dataPath('secrets.enc.json'), demo = config.demo, kdf } = {}) {
  const master = demo ? new SecretStore({ file: null }) : new SecretStore({ file, ...(kdf ? { kdf } : {}) });
  const local = new LocalStore({ file: demo ? null : path.join(path.dirname(file), 'secrets.local.json') });
  if (local.error) logger.warn(`Saved keys: ${local.error}. Keys from .env are used instead.`);
  store = new KeyRing({ master, local });
  if (demo) store.create('demo-mode-no-password');
  applySaved(); // the keys without a password are in use right away
  registerKnown();
  return store;
}

export function onSecretsChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const changed = (names) => { for (const fn of listeners) { try { fn(names); } catch { /* a listener must not break saving */ } } };

export function unlockSecrets(password) {
  const moved = store.unlock(password);
  if (moved.length) logger.info(`Saved keys: ${moved.join(', ')} no longer need the master password (only real-money keys do)`);
  applySaved();
  changed(store.names());
}

export function createSecrets(password) {
  store.create(password);
  changed([]);
}

/** Where a value comes from: saved here, from .env (or the environment), or not set. */
export function sourceOf(name) {
  if (store?.has(name)) return 'saved';
  const envValue = original.has(name) ? original.get(name) : process.env[name];
  return envValue ? 'env' : 'unset';
}

/** What the browser may see about a field: never a secret value. */
export function fieldView(f) {
  const source = sourceOf(f.env);
  const value = process.env[f.env] || '';
  const base = {
    env: f.env, label: f.label, hint: f.hint, link: f.link, required: !!f.required, secret: !!f.secret,
    kind: f.kind || 'text', choices: f.choices || null, apply: f.apply || 'restart', source, set: source !== 'unset',
  };
  if (!value) return base;
  if (f.secret) return { ...base, masked: value.length >= 12 ? `••••${value.slice(-4)}` : '••••••' };
  return { ...base, value };
}

const VALUE_RX = /^[\x20-\x7E -￿]*$/; // printable, no newlines or control characters (they would break .env)

export function validateValue(f, value) {
  if (typeof value !== 'string') throw new Error('The value must be text');
  const v = value.trim();
  if (!v) throw new Error('The value is empty: use Remove to clear a saved value');
  if (v.length > 4096) throw new Error('The value is too long');
  if (!VALUE_RX.test(v)) throw new Error('The value contains line breaks or control characters');
  if (f.kind === 'choice' && !f.choices.includes(v)) throw new Error(`Choose one of: ${f.choices.join(', ')}`);
  if (f.kind === 'number' && !(Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) < 65536)) throw new Error('Enter a whole number');
  if (f.kind === 'decimal' && !(/^\d{1,6}(\.\d{1,8})?$/.test(v) && Number(v) >= 0)) throw new Error('Enter a number such as 0.0025');
  return v;
}

/** Save one value. Returns the field view (no secret in it). */
export function saveValue(env, value) {
  const f = fieldByEnv(env);
  if (!f) throw new Error('Unknown setting');
  const v = validateValue(f, value);
  if (f.secret) registerSecret(v); // hidden in logs from now on, even if saving fails
  store.set(env, v);
  setEnv(env, v);
  refreshConfig();
  changed([env]);
  return fieldView(f);
}

export function removeValue(env) {
  const f = fieldByEnv(env);
  if (!f) throw new Error('Unknown setting');
  if (!store.delete(env)) throw new Error('Nothing is saved for this setting');
  setEnv(env, original.get(env));
  refreshConfig();
  changed([env]);
  return fieldView(f);
}

export function servicesView() {
  return allServices().map(s => ({
    id: s.id, group: s.group || null, name: s.name, about: s.about, test: !!s.test, platform: s.platform || null,
    warning: s.warning || null,
    oauth: typeof s.oauth === 'function' ? s.oauth() : null, // login status only, never a token
    actions: typeof s.actions === 'function' ? s.actions() : null,
    fields: s.fields.map(fieldView),
  }));
}

const envQuote = (v) => (/^[A-Za-z0-9_@.:/+=,-]*$/.test(v) ? v : `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);

/**
 * Write every saved value into a .env file as plain text (other lines are kept). Returns the names written.
 * The caller asks for a typed confirmation first.
 */
export function exportToEnv(file = '.env') {
  if (!store || store.state === 'locked') throw new Error('Unlock the real-money keys first, so they are written too');
  const saved = store.entries().filter(([name]) => fieldByEnv(name));
  if (!saved.length) throw new Error('Nothing is saved yet');
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  const names = new Set(saved.map(([n]) => n));
  const kept = lines.filter(l => !names.has((/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=/.exec(l) || [])[1]));
  while (kept.length && kept.at(-1) === '') kept.pop();
  const out = [...kept, '', `# Exported from the Configuration section of the Settings tab on ${new Date().toISOString().slice(0, 10)}`, ...saved.map(([n, v]) => `${n}=${envQuote(v)}`), ''];
  fs.writeFileSync(file, out.join('\n'), { mode: 0o600 });
  return saved.map(([n]) => n);
}

/** For tests: forget the env snapshot. */
export function resetSecretsForTests() {
  for (const [name, v] of original) { if (v === undefined) delete process.env[name]; else process.env[name] = v; }
  original.clear();
  listeners.clear();
  store = null;
}
