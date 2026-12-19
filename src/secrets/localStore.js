import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { dataPath } from '../dataDir.js';

/**
 * Saved keys that need no master password (everything but real-money keys, see keyRing.js):
 * data/secrets.local.json, encrypted with AES-256-GCM under a random key kept in data/secrets.local.key.
 *
 * Both files are readable by the bot's user only (mode 600). This keeps the keys out of plain sight and out of
 * backups of the json alone, but anyone who can read the bot's folder can read them, as with .env: that is the
 * price of not typing a password after each start. Real-money keys never come here.
 * With `file: null` it lives in memory only (demo mode and tests).
 */
export class LocalStore {
  constructor({ file = dataPath('secrets.local.json'), keyFile = file ? file.replace(/\.json$/, '.key') : null } = {}) {
    this.file = file;
    this.keyFile = keyFile;
    this.values = {};
    this.error = null; // why the file could not be read (then nothing is saved over it)
    if (file) this.#load();
  }

  get memoryOnly() { return !this.file; }

  has(name) { return Object.hasOwn(this.values, name); }
  get(name) { return this.has(name) ? this.values[name] : undefined; }
  names() { return Object.keys(this.values); }
  entries() { return Object.entries(this.values); }

  set(name, value) {
    this.#writable();
    this.values[name] = String(value);
    this.#save();
  }

  delete(name) {
    this.#writable();
    if (!this.has(name)) return false;
    delete this.values[name];
    this.#save();
    return true;
  }

  #writable() {
    if (this.error) throw new Error(`${this.error}. Move ${this.file} away to start a new one.`);
  }

  /** The key of the file: made once, the first time something is saved. */
  #key(create) {
    if (fs.existsSync(this.keyFile)) {
      const key = Buffer.from(fs.readFileSync(this.keyFile, 'utf8').trim(), 'base64');
      if (key.length !== 32) throw new Error(`${this.keyFile} is not a key this bot made`);
      return key;
    }
    if (!create) return null;
    const key = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(this.keyFile), { recursive: true });
    fs.writeFileSync(this.keyFile, key.toString('base64'), { mode: 0o600, flag: 'wx' }); // never replaces a key
    return key;
  }

  #load() {
    if (!fs.existsSync(this.file)) return;
    try {
      const key = this.#key(false);
      if (!key) throw new Error(`${this.keyFile} is missing, so ${this.file} cannot be read`);
      const doc = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (doc.v !== 1 || !doc.iv || !doc.tag || !doc.data) throw new Error(`${this.file} has an unknown format`);
      const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(doc.iv, 'base64'));
      d.setAAD(Buffer.from('local-v1'));
      d.setAuthTag(Buffer.from(doc.tag, 'base64'));
      const values = JSON.parse(Buffer.concat([d.update(Buffer.from(doc.data, 'base64')), d.final()]).toString('utf8'));
      if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error(`${this.file} has an unknown format`);
      this.values = Object.fromEntries(Object.entries(values).filter(([, v]) => typeof v === 'string'));
    } catch (err) {
      this.error = /cannot be read|unknown format|not a key/.test(err.message) ? err.message : `${this.file} cannot be read (it was changed, or its key is not the one it was saved with)`;
      this.values = {};
    }
  }

  #save() {
    if (this.memoryOnly) return;
    const key = this.#key(true);
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from('local-v1'));
    const data = Buffer.concat([c.update(JSON.stringify(this.values), 'utf8'), c.final()]);
    const out = { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}
