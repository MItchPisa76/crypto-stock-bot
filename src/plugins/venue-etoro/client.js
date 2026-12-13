import crypto from 'node:crypto';
import { RateGate, fetchWithTimeout, sleep, toText } from '../../brokers/util.js';
import { registerSecret } from '../../secrets/redact.js';

/**
 * HTTP client for the eToro public API (https://public-api.etoro.com). One client per key pair:
 * 'demo' (the virtual account) or 'real'.
 *
 * Every request carries x-api-key, x-user-key and a new x-request-id (eToro also uses it to spot a
 * repeated order). eToro allows 60 reads and 20 writes a minute per user key, so reads are spaced
 * 1 s apart and writes 3 s apart; a 429 pauses for its Retry-After.
 */
export const BASE = 'https://public-api.etoro.com';

export const KEYS = {
  demo: { api: 'ETORO_API_KEY', user: 'ETORO_USER_KEY' },
  real: { api: 'ETORO_LIVE_API_KEY', user: 'ETORO_LIVE_USER_KEY' },
};

const env = (k) => (process.env[k] || '').trim();

/** A readable error from an eToro answer (its body is a ProblemDetails object: title, detail). */
export function etoroError(status, body) {
  const detail = toText(body?.detail, 200) || toText(body?.title, 120) || toText(body?.message, 200);
  const more = detail ? `: ${detail}` : '';
  if (status === 401) return `eToro refused the keys (HTTP 401): check the API key and the user key${more}`;
  if (status === 403) return `eToro refused the request (HTTP 403): the key may lack this permission, or the account needs verification${more}`;
  if (status === 429) return 'eToro rate limit reached: slowing down';
  return `eToro HTTP ${status}${more}`;
}

export class EtoroClient {
  constructor({ account, fetchFn = (...a) => fetch(...a), now = () => Date.now(), wait = sleep, requestId = () => crypto.randomUUID() }) {
    Object.assign(this, { account, fetchFn, now, wait, requestId });
    this.reads = new RateGate({ minMs: 1_050, now, wait });
    this.writes = new RateGate({ minMs: 3_050, now, wait });
  }

  keys() {
    const k = KEYS[this.account];
    return { api: env(k.api), user: env(k.user), names: [k.api, k.user] };
  }

  hasKeys() { const k = this.keys(); return !!(k.api && k.user); }

  /** method, path (from /api/...), query object, JSON body. Returns the parsed JSON (or null for an empty body). */
  async request(method, path, { query = {}, body, retry = true } = {}) {
    const { api, user, names } = this.keys();
    if (!api || !user) throw new Error(`Add ${names.join(' and ')} in the Configuration section of the Settings tab first`);
    registerSecret(api);
    registerSecret(user);
    const gate = method === 'GET' ? this.reads : this.writes;
    const q = Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '');
    const qs = q.length ? `?${new URLSearchParams(q.map(([k, v]) => [k, String(v)]))}` : '';
    try {
      return await gate.run(async () => {
        const headers = { 'x-api-key': api, 'x-user-key': user, 'x-request-id': this.requestId(), Accept: 'application/json' };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        const res = await fetchWithTimeout(this.fetchFn, `${BASE}${path}${qs}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
        const text = await res.text().catch(() => '');
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
        if (res.ok) return parsed;
        if (res.status === 429) {
          const s = Number(res.headers?.get?.('retry-after'));
          gate.pause(Number.isFinite(s) && s > 0 && s < 120 ? s * 1000 : 10_000);
        }
        const err = new Error(etoroError(res.status, parsed));
        err.status = res.status;
        throw err;
      });
    } catch (err) {
      // a read is asked once more after a 429 (the gate waits first); a write never is
      if (retry && err.status === 429 && method === 'GET') return this.request(method, path, { query, body, retry: false });
      throw err;
    }
  }

  get(path, query) { return this.request('GET', path, { query }); }
  post(path, body = {}) { return this.request('POST', path, { body }); }
  patch(path, body = {}) { return this.request('PATCH', path, { body }); }
}
