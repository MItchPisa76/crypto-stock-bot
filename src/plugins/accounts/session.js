import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Signed cookies for the gateway's own Google sign-in (google.js). A cookie holds a small JSON value and an
 * HMAC-SHA256 signature made with a secret only the gateway knows, so a browser cannot change or forge it.
 * Used for the session (who is signed in, until when) and for the short-lived sign-in state.
 */

/** 'a=1; b=2' -> { a: '1', b: '2' } */
export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) out[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim());
  }
  return out;
}

const signatureOf = (body, secret) => crypto.createHmac('sha256', secret).update(body).digest('base64url');

/** value (with `exp` in ms) -> 'body.signature' */
export function sign(value, secret) {
  const body = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${body}.${signatureOf(body, secret)}`;
}

/** 'body.signature' -> the value, or null when the signature is wrong, it is unreadable or `exp` has passed. */
export function unsign(text, secret, now = Date.now()) {
  const [body, signature, extra] = String(text || '').split('.');
  if (!body || !signature || extra !== undefined) return null;
  const want = Buffer.from(signatureOf(body, secret));
  const got = Buffer.from(signature);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  try {
    const value = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return value && Number(value.exp) > now ? value : null;
  } catch {
    return null;
  }
}

/**
 * A Set-Cookie header: HttpOnly, SameSite=Lax (the Google callback is a top-level visit), Secure on https.
 * Without `maxAgeS` it is a browser-session cookie: gone when the browser closes.
 */
export function cookieHeader(name, value, { maxAgeS, secure }) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax${maxAgeS === undefined ? '' : `; Max-Age=${maxAgeS}`}${secure ? '; Secure' : ''}`;
}

/**
 * The secret for the signatures, kept in <ACCOUNTS_DIR>/session.key (made once, readable by this user only).
 * Deleting the file signs everyone out.
 */
export function sessionSecret(file) {
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const secret = crypto.randomBytes(32).toString('base64url');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}
