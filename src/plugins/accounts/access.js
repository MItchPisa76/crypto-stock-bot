import crypto from 'node:crypto';

/**
 * Cloudflare Access sign-in check. Cloudflare signs people in (Google as the login method) and adds a
 * signed token to every request in the header Cf-Access-Jwt-Assertion. Only that signed token is trusted,
 * never a plain email header. Rules from Cloudflare's "Validate JWTs" page: RS256, key by `kid` from
 * https://<team>.cloudflareaccess.com/cdn-cgi/access/certs, `iss` = that address, `aud` contains the
 * application's AUD tag, `exp` in the future, `nbf` not in the future.
 */

/** A key id the cached key list does not have yet (Cloudflare rotates keys every 6 weeks). */
export class UnknownKey extends Error {}

/** 'myteam.cloudflareaccess.com' or 'https://myteam.cloudflareaccess.com/' -> 'https://myteam.cloudflareaccess.com' */
export function issuerOf(teamDomain) {
  return `https://${String(teamDomain).trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
}

const readPart = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
const CLOCK_SLACK_S = 60; // small clock differences between Cloudflare and this computer

/**
 * Checks a token against the key list. Returns { email } (lowercase), or throws with a plain reason.
 * @param keys  the `keys` array of the certs answer (JWKs with `kid`)
 */
export function verifyAccessToken(token, { teamDomain, aud, keys, now = Date.now() }) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('no sign-in token');
  let header, claims;
  try {
    header = readPart(parts[0]);
    claims = readPart(parts[1]);
  } catch {
    throw new Error('unreadable sign-in token');
  }
  if (header.alg !== 'RS256') throw new Error('unexpected sign-in token type');
  const jwk = (keys || []).find((k) => k.kid === header.kid);
  if (!jwk) throw new UnknownKey('sign-in key not known yet');
  const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  if (!crypto.verify('RSA-SHA256', signed, key, Buffer.from(parts[2], 'base64url'))) throw new Error('sign-in token signature is wrong');
  if (claims.iss !== issuerOf(teamDomain)) throw new Error('sign-in token comes from another Cloudflare team');
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud || !audiences.includes(aud)) throw new Error('sign-in token is for another application');
  const nowS = now / 1000;
  if (!(claims.exp > nowS - CLOCK_SLACK_S)) throw new Error('sign-in expired, open the page again');
  if (claims.nbf && claims.nbf > nowS + CLOCK_SLACK_S) throw new Error('sign-in token is not valid yet');
  if (!claims.email) throw new Error('sign-in token has no email');
  return { email: String(claims.email).trim().toLowerCase() };
}

const KEYS_TTL_MS = 60 * 60 * 1000; // read the key list again every hour
const REFRESH_GAP_MS = 60 * 1000; // an unknown key id reads it again, at most once a minute

/** Checks tokens with Cloudflare's key list, downloaded when needed. */
export class AccessChecker {
  constructor({ teamDomain, aud, fetchFn = fetch, now = () => Date.now() }) {
    this.teamDomain = teamDomain;
    this.aud = aud;
    this.fetchFn = fetchFn;
    this.now = now;
    this.keys = [];
    this.readAt = 0;
  }

  async #readKeys() {
    this.readAt = this.now();
    const res = await this.fetchFn(`${issuerOf(this.teamDomain)}/cdn-cgi/access/certs`);
    if (!res.ok) throw new Error(`Cloudflare key list answered ${res.status}`);
    const body = await res.json();
    if (!Array.isArray(body?.keys)) throw new Error('Cloudflare key list has no keys');
    this.keys = body.keys;
  }

  /** { email } for a good token, else throws. */
  async verify(token) {
    if (!this.keys.length || this.now() - this.readAt > KEYS_TTL_MS) await this.#readKeys();
    const check = () => verifyAccessToken(token, { teamDomain: this.teamDomain, aud: this.aud, keys: this.keys, now: this.now() });
    try {
      return check();
    } catch (err) {
      if (!(err instanceof UnknownKey) || this.now() - this.readAt < REFRESH_GAP_MS) throw err;
      await this.#readKeys();
      return check();
    }
  }
}
