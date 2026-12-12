import crypto from 'crypto';
import config from '../../config.js';
import { getStore } from '../../secrets/index.js';
import { isRealMoney } from '../../secrets/keyRing.js';
import { registerSecret } from '../../secrets/redact.js';
import { fetchWithTimeout, toNum } from '../util.js';

/**
 * Saxo OpenAPI login: OAuth 2.0 authorization code grant for a personal app
 * (https://www.developer.saxo/openapi/learn/oauth-authorization-code-grant).
 *
 *   authorize: GET {auth}/authorize?response_type=code&client_id&state&redirect_uri
 *   token:     POST {auth}/token, HTTP Basic client_id:client_secret,
 *              grant_type=authorization_code&code&redirect_uri   (or grant_type=refresh_token&refresh_token&redirect_uri)
 *   answer:    { access_token, expires_in (1200), token_type, refresh_token, refresh_token_expires_in (2400) }
 *
 * Environments (https://www.developer.saxo/openapi/learn/environments): SIM and LIVE have their own app keys,
 * login host and gateway. Tokens are stored only in the encrypted secrets file, refreshed 60 s before they expire,
 * one refresh at a time.
 */
export const ENVS = {
  sim: { label: 'SIM', auth: 'https://sim.logonvalidation.net', gateway: 'https://gateway.saxobank.com/sim/openapi', keys: ['SAXO_APP_KEY', 'SAXO_APP_SECRET'] },
  live: { label: 'live', auth: 'https://live.logonvalidation.net', gateway: 'https://gateway.saxobank.com/openapi', keys: ['SAXO_LIVE_APP_KEY', 'SAXO_LIVE_APP_SECRET'] },
};
export const TOKEN_NAME = { sim: 'SAXO_SIM_TOKENS', live: 'SAXO_LIVE_TOKENS' }; // internal: never shown, never editable

const env = (k) => (process.env[k] || '').trim();

export class SaxoAuth {
  /**
   * @param store   () => the secrets store (encrypted file; memory in demo and tests)
   * @param redirectUri  where Saxo sends the browser back (must be registered on the app)
   */
  constructor({ store = getStore, fetchFn = (...a) => fetch(...a), now = () => Date.now(), redirectUri = () => `http://localhost:${config.server.port}/api/oauth/saxo/callback` } = {}) {
    this.store = store;
    this.fetchFn = fetchFn;
    this.now = now;
    this.redirectUri = redirectUri;
    this.pending = new Map(); // state -> { env, at }
    this.refreshing = {};
    this.cache = {};
  }

  appKeys(e) {
    const [k, s] = ENVS[e].keys;
    return { key: env(k), secret: env(s), names: [k, s] };
  }

  /** Step 1: the address to send the browser to. */
  loginUrl(e) {
    if (!ENVS[e]) throw new Error('Unknown Saxo environment');
    const { key, names } = this.appKeys(e);
    if (!key || !this.appKeys(e).secret) throw new Error(`Add ${names.join(' and ')} first`);
    const s = this.store();
    if (!s || (isRealMoney(TOKEN_NAME[e]) && !s.unlocked)) throw new Error('Saxo real-money tokens are kept behind the master password: set or unlock it first'); // simulation tokens need no unlock
    const state = crypto.randomBytes(24).toString('base64url');
    for (const [k, v] of this.pending) if (this.now() - v.at > 10 * 60_000) this.pending.delete(k);
    this.pending.set(state, { env: e, at: this.now() });
    const q = new URLSearchParams({ response_type: 'code', client_id: key, state, redirect_uri: this.redirectUri() });
    return `${ENVS[e].auth}/authorize?${q}`;
  }

  /** Step 2: Saxo sent the browser back with ?code&state. */
  async callback({ code, state }) {
    const p = typeof state === 'string' ? this.pending.get(state) : null;
    if (!p || this.now() - p.at > 10 * 60_000) throw new Error('This login link is unknown or expired: start the Saxo login again');
    this.pending.delete(state);
    if (typeof code !== 'string' || !/^[\w\-.~+/=]{4,2048}$/.test(code)) throw new Error('Saxo sent no usable code');
    await this.#token(p.env, { grant_type: 'authorization_code', code, redirect_uri: this.redirectUri() });
    return p.env;
  }

  async #token(e, form) {
    const { key, secret } = this.appKeys(e);
    const res = await fetchWithTimeout(this.fetchFn, `${ENVS[e].auth}/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || typeof body.access_token !== 'string' || !body.access_token) {
      if (form.grant_type === 'refresh_token') this.logout(e);
      throw new Error(res.status === 400 || res.status === 401 ? `Saxo refused the login (HTTP ${res.status}): log in to Saxo ${ENVS[e].label} again in the Configuration section of the Settings tab` : `Saxo login failed (HTTP ${res.status})`);
    }
    const t = {
      access_token: body.access_token,
      refresh_token: typeof body.refresh_token === 'string' ? body.refresh_token : '',
      expires_at: this.now() + Math.max(60, toNum(body.expires_in) ?? 1200) * 1000,
      refresh_expires_at: this.now() + Math.max(60, toNum(body.refresh_token_expires_in) ?? 2400) * 1000,
    };
    registerSecret(t.access_token);
    registerSecret(t.refresh_token);
    this.store().set(TOKEN_NAME[e], JSON.stringify(t));
    this.cache[e] = t;
    return t;
  }

  #tokens(e) {
    if (this.cache[e]) return this.cache[e];
    const raw = this.store()?.get?.(TOKEN_NAME[e]);
    if (!raw) return null;
    try {
      const t = JSON.parse(raw);
      registerSecret(t.access_token);
      registerSecret(t.refresh_token);
      return (this.cache[e] = t);
    } catch { return null; }
  }

  /** A valid access token (refreshed when it expires within 60 s), or a readable error. */
  async accessToken(e) {
    const t = this.#tokens(e);
    if (!t) throw new Error(`Not logged in to Saxo ${ENVS[e].label}: use "Log in" in the Configuration section of the Settings tab`);
    if (t.expires_at - 60_000 > this.now()) return t.access_token;
    if (!t.refresh_token || t.refresh_expires_at <= this.now()) {
      this.logout(e);
      throw new Error(`The Saxo ${ENVS[e].label} login expired: log in again in the Configuration section of the Settings tab`);
    }
    this.refreshing[e] ||= this.#token(e, { grant_type: 'refresh_token', refresh_token: t.refresh_token, redirect_uri: this.redirectUri() })
      .finally(() => { this.refreshing[e] = null; });
    return (await this.refreshing[e]).access_token;
  }

  /** After a 401: the next call refreshes. */
  expire(e) { const t = this.#tokens(e); if (t) t.expires_at = 0; }

  logout(e) {
    delete this.cache[e];
    try { this.store()?.delete?.(TOKEN_NAME[e]); } catch { /* locked: nothing saved to remove */ }
  }

  /** For the Configuration section of the Settings tab: never the tokens themselves. */
  status() {
    const out = {};
    for (const e of Object.keys(ENVS)) {
      const t = this.#tokens(e);
      const { key, secret } = this.appKeys(e);
      out[e] = {
        label: ENVS[e].label,
        appKeys: !!(key && secret),
        loggedIn: !!t && t.refresh_expires_at > this.now(),
        until: t ? Math.max(t.expires_at, t.refresh_expires_at) : null,
      };
    }
    return out;
  }
}
