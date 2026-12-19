import crypto from 'node:crypto';
import { parseCookies, sign, unsign, cookieHeader } from './session.js';

/**
 * Google sign-in done by the gateway itself, for when Cloudflare Access is not set up (settings.js mode
 * 'google'). OpenID Connect "server flow" from Google's "OpenID Connect" page:
 *   1. /auth/google/login sends the browser to Google with a random `state` and `nonce` (kept in a signed cookie)
 *   2. Google sends it back to /auth/google/callback with a `code`; the gateway checks `state` and swaps the code
 *      for an ID token at Google's token address, using the client secret
 *   3. the ID token's email (verified by Google) goes into a signed session cookie for SESSION_DAYS
 * The ID token comes straight from Google over HTTPS in answer to our client secret, so Google's page says its
 * signature need not be checked again; its issuer, audience, expiry, nonce and email_verified are checked.
 * The client ID and secret stay in the gateway; no bot ever sees them.
 */

export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
export const LOGIN_PATH = '/auth/google/login';
export const CALLBACK_PATH = '/auth/google/callback';
export const SIGN_OUT_PATH = '/auth/sign-out';
export const SESSION_COOKIE = 'bot_session';
const STATE_COOKIE = 'bot_signin';
const SESSION_DAYS = 7;
const STATE_MINUTES = 10; // time to finish the Google page

/** Only a path on this site to come back to ('/x?y'), never another site ('//evil.com', 'https://…'). */
export function safeBack(back) {
  const text = String(back || '');
  return text.startsWith('/') && !text.startsWith('//') && !text.startsWith('/\\') ? text : '/';
}

/** The ID token's claims after the checks above; throws with a plain reason. */
export function checkIdToken(idToken, { clientId, nonce, now = Date.now() }) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('Google sent no ID token');
  let claims;
  try {
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new Error('unreadable ID token');
  }
  if (!ISSUERS.includes(claims.iss)) throw new Error('the ID token is not from Google');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(clientId)) throw new Error('the ID token is for another application');
  if (!(Number(claims.exp) * 1000 > now)) throw new Error('the ID token has expired');
  if (!nonce || claims.nonce !== nonce) throw new Error('the sign-in did not start here (nonce)');
  if (claims.email_verified !== true || typeof claims.email !== 'string') throw new Error('Google has not verified this email');
  return claims;
}

export class GoogleSignIn {
  /**
   * @param publicUrl  the address people open (redirect address = publicUrl + CALLBACK_PATH, added in Google Cloud)
   * @param secret     signs the cookies (session.js sessionSecret)
   * @param fetch      injectable for tests (no network in tests)
   */
  constructor({ clientId, clientSecret, publicUrl, secret, fetch = globalThis.fetch, now = () => Date.now() }) {
    Object.assign(this, { clientId, clientSecret, publicUrl, secret, fetch, now });
    this.secure = publicUrl.startsWith('https://');
    this.redirectUri = `${publicUrl}${CALLBACK_PATH}`;
  }

  /** The signed-in email from the session cookie; throws when there is none. */
  who(req) {
    const session = unsign(parseCookies(req.headers.cookie)[SESSION_COOKIE], this.secret, this.now());
    if (!session?.email) throw new Error('not signed in');
    return { email: session.email };
  }

  /** Not signed in: a page visit goes to Google (and back here after), anything else gets a plain 401. */
  notSignedIn(req, res) {
    const page = req.method === 'GET' && String(req.headers.accept || '').includes('text/html');
    if (page) return redirect(res, `${LOGIN_PATH}?back=${encodeURIComponent(safeBack(req.url))}`);
    res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`Not signed in. Open ${this.publicUrl} to sign in with Google.`);
  }

  /** The sign-in addresses. Returns true when it answered the request. */
  async routes(req, res) {
    const url = new URL(req.url, this.publicUrl);
    if (url.pathname === LOGIN_PATH) return this.#login(res, url), true;
    if (url.pathname === CALLBACK_PATH) return await this.#callback(req, res, url), true;
    if (url.pathname === SIGN_OUT_PATH) return this.#signOut(res), true;
    return false;
  }

  #login(res, url) {
    const state = crypto.randomBytes(16).toString('base64url');
    const nonce = crypto.randomBytes(16).toString('base64url');
    const back = safeBack(url.searchParams.get('back'));
    const exp = this.now() + STATE_MINUTES * 60_000;
    const query = new URLSearchParams({
      client_id: this.clientId, redirect_uri: this.redirectUri, response_type: 'code',
      scope: 'openid email', state, nonce, prompt: 'select_account',
    });
    redirect(res, `${AUTH_URL}?${query}`, cookieHeader(STATE_COOKIE, sign({ state, nonce, back, exp }, this.secret), { maxAgeS: STATE_MINUTES * 60, secure: this.secure }));
  }

  async #callback(req, res, url) {
    const started = unsign(parseCookies(req.headers.cookie)[STATE_COOKIE], this.secret, this.now());
    const clearState = cookieHeader(STATE_COOKIE, '', { maxAgeS: 0, secure: this.secure });
    if (url.searchParams.get('error')) return page(res, 403, `Google sign-in was cancelled (${esc(url.searchParams.get('error'))}).`, clearState);
    if (!started || url.searchParams.get('state') !== started.state) return page(res, 403, 'This sign-in link is old or did not start here. Try again.', clearState);
    let claims;
    try {
      const answer = await this.fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: url.searchParams.get('code') || '', client_id: this.clientId, client_secret: this.clientSecret,
          redirect_uri: this.redirectUri, grant_type: 'authorization_code',
        }).toString(),
      });
      const body = await answer.json().catch(() => ({}));
      if (!answer.ok) throw new Error(`Google refused the sign-in (${body.error || answer.status})`);
      claims = checkIdToken(body.id_token, { clientId: this.clientId, nonce: started.nonce, now: this.now() });
    } catch (err) {
      return page(res, 403, `Sign-in failed: ${esc(err.message)}. Try again.`, clearState);
    }
    const exp = this.now() + SESSION_DAYS * 86_400_000;
    const session = cookieHeader(SESSION_COOKIE, sign({ email: claims.email.toLowerCase(), exp }, this.secret), { maxAgeS: SESSION_DAYS * 86_400, secure: this.secure });
    redirect(res, safeBack(started.back), [session, clearState]);
  }

  #signOut(res) {
    page(res, 200, `Signed out. <a href="${LOGIN_PATH}">Sign in again</a>`, cookieHeader(SESSION_COOKIE, '', { maxAgeS: 0, secure: this.secure }));
  }
}

/** Text from Google or the address bar goes into the page as text, never as HTML. */
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function redirect(res, location, cookies) {
  res.writeHead(302, { location, 'cache-control': 'no-store', ...(cookies ? { 'set-cookie': cookies } : {}) });
  res.end();
}

function page(res, status, html, cookies) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...(cookies ? { 'set-cookie': cookies } : {}) });
  res.end(`<!doctype html><meta charset="utf-8"><title>Sign in</title><p style="font-family:sans-serif">${html}</p>`);
}
