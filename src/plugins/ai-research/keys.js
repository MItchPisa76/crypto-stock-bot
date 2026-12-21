import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * The AI access key of this bot. The key is shown once when it is made; only its SHA-256 hash is saved
 * (data/ai-research.json), so a copy of the data folder does not give access.
 *
 * A key looks like `<prefix>.<random>`: the prefix is the account's folder name inside the accounts gateway
 * (ACCOUNT_ID), so the gateway knows which account's bot to pass the request to; a bot on its own uses `bot`.
 */
export const PREFIX = /^[a-z0-9][a-z0-9-]{0,62}$/;

const hashOf = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');

/** 'acme.xyz' -> 'acme'; null when the text is not shaped like a key. */
export function prefixOf(key) {
  const text = String(key || '');
  const at = text.indexOf('.');
  if (at < 1) return null;
  const prefix = text.slice(0, at);
  return PREFIX.test(prefix) && text.length - at > 20 ? prefix : null;
}

export class KeyStore {
  /** @param file  where the hash is kept, null = memory only (demo, tests) */
  constructor({ file = null, now = () => Date.now() } = {}) {
    this.file = file;
    this.now = now;
    this.saved = this.#load(); // { hash, prefix, createdAt, lastUsedAt } or null
  }

  #load() {
    if (!this.file) return null;
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return typeof data?.hash === 'string' ? data : null;
    } catch {
      return null; // no file yet, or not readable: no key
    }
  }

  #save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    if (this.saved) fs.writeFileSync(this.file, `${JSON.stringify(this.saved, null, 2)}\n`, { mode: 0o600 });
    else fs.rmSync(this.file, { force: true });
  }

  /** What the Settings dialog shows: never the key itself. */
  view() {
    const s = this.saved;
    return s ? { hasKey: true, prefix: s.prefix, createdAt: s.createdAt, lastUsedAt: s.lastUsedAt ?? null } : { hasKey: false };
  }

  /** A new key (the old one stops working). Returns the key: the only time it is shown. */
  create(prefix) {
    if (!PREFIX.test(prefix)) throw new Error(`Bad key prefix "${prefix}"`);
    const key = `${prefix}.${crypto.randomBytes(32).toString('base64url')}`;
    this.saved = { hash: hashOf(key), prefix, createdAt: this.now(), lastUsedAt: null };
    this.#save();
    return key;
  }

  /** Remove the key: AI access stops. */
  remove() {
    this.saved = null;
    this.#save();
  }

  /** True when `key` is this bot's key (compared in constant time). Notes when it was last used, in memory. */
  check(key) {
    if (!this.saved || !key) return false;
    const a = Buffer.from(hashOf(key), 'hex');
    const b = Buffer.from(this.saved.hash, 'hex');
    const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (ok) this.saved.lastUsedAt = this.now();
    return ok;
  }
}
