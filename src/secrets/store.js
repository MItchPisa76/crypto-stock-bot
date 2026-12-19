import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { dataPath } from '../dataDir.js';

/**
 * Encrypted secrets file (data/secrets.enc.json).
 *
 * - Key: scrypt(master password, random 16-byte salt), Node's built-in crypto, no native module.
 * - Cipher: AES-256-GCM with a fresh 12-byte IV on every save; the header (version, KDF settings,
 *   salt) is authenticated as additional data, so any edit to the file fails to decrypt.
 * - Only the derived key stays in memory; the password itself is not kept.
 * - With `file: null` the store lives in memory only (demo mode and tests).
 */
export const DEFAULT_KDF = { N: 2 ** 15, r: 8, p: 1 };
export const MIN_PASSWORD = 10;

export class WrongPasswordError extends Error {
  constructor() {
    super('Wrong master password, or the secrets file was changed outside the bot');
    this.code = 'WRONG_PASSWORD';
  }
}

const b64 = (buf) => Buffer.from(buf).toString('base64');
const unb64 = (s) => Buffer.from(String(s), 'base64');

function deriveKey(password, salt, { N, r, p }) {
  return crypto.scryptSync(String(password).normalize('NFKC'), salt, 32, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 });
}

const headerOf = (doc) => JSON.stringify({ v: doc.v, kdf: doc.kdf, N: doc.N, r: doc.r, p: doc.p, salt: doc.salt });

export class SecretStore {
  /** @param {{file?: string|null, kdf?: {N:number,r:number,p:number}}} opts */
  constructor({ file = dataPath('secrets.enc.json'), kdf = DEFAULT_KDF } = {}) {
    this.file = file;
    this.kdf = kdf;
    this.key = null;
    this.salt = null;
    this.values = null; // name -> value, only while unlocked
  }

  get memoryOnly() { return !this.file; }
  exists() { return this.memoryOnly ? this.values !== null : fs.existsSync(this.file); }
  get unlocked() { return this.values !== null; }
  get state() { return this.unlocked ? 'unlocked' : this.exists() ? 'locked' : 'none'; }

  /** First use: choose the master password. */
  create(password) {
    if (this.exists()) throw new Error('A secrets file already exists: unlock it instead');
    if (String(password || '').length < MIN_PASSWORD) throw new Error(`The master password needs at least ${MIN_PASSWORD} characters`);
    this.salt = crypto.randomBytes(16);
    this.key = this.memoryOnly ? null : deriveKey(password, this.salt, this.kdf);
    this.values = {};
    this.#save();
  }

  unlock(password) {
    if (this.unlocked) return;
    if (this.memoryOnly) throw new Error('Nothing to unlock');
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      throw new Error('The secrets file cannot be read');
    }
    if (doc.v !== 1 || doc.kdf !== 'scrypt' || !doc.salt || !doc.iv || !doc.tag || !doc.data) throw new Error('The secrets file has an unknown format');
    const N = Number(doc.N); const r = Number(doc.r); const p = Number(doc.p);
    if (!Number.isInteger(N) || N < 2 ** 10 || N > 2 ** 20 || !(r >= 1 && r <= 32) || !(p >= 1 && p <= 16)) throw new Error('The secrets file has unsafe settings');
    const salt = unb64(doc.salt);
    const key = deriveKey(password, salt, { N, r, p });
    let plain;
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, unb64(doc.iv));
      d.setAAD(Buffer.from(headerOf(doc)));
      d.setAuthTag(unb64(doc.tag));
      plain = Buffer.concat([d.update(unb64(doc.data)), d.final()]).toString('utf8');
    } catch {
      throw new WrongPasswordError();
    }
    const values = JSON.parse(plain);
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('The secrets file has an unknown format');
    this.kdf = { N, r, p };
    this.salt = salt;
    this.key = key;
    this.values = Object.fromEntries(Object.entries(values).filter(([, v]) => typeof v === 'string'));
  }

  lock() {
    if (this.memoryOnly) return;
    if (this.key) this.key.fill(0);
    this.key = null;
    this.values = null;
  }

  #need() {
    if (!this.unlocked) throw new Error(this.exists() ? 'The secrets are locked: enter the master password first' : 'Choose a master password first');
  }

  has(name) { return !!this.values && Object.hasOwn(this.values, name); }
  get(name) { return this.has(name) ? this.values[name] : undefined; }
  names() { return this.values ? Object.keys(this.values) : []; }
  entries() { return this.values ? Object.entries(this.values) : []; }

  set(name, value) {
    this.#need();
    this.values[name] = String(value);
    this.#save();
  }

  delete(name) {
    this.#need();
    if (!this.has(name)) return false;
    delete this.values[name];
    this.#save();
    return true;
  }

  #save() {
    if (this.memoryOnly) return;
    const doc = { v: 1, kdf: 'scrypt', ...this.kdf, salt: b64(this.salt) };
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    c.setAAD(Buffer.from(headerOf(doc)));
    const data = Buffer.concat([c.update(JSON.stringify(this.values), 'utf8'), c.final()]);
    const out = { ...doc, iv: b64(iv), tag: b64(c.getAuthTag()), data: b64(data) };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}
