import { forward as forwardToBot } from './proxy.js';
import { sendPage, registerHtml, cookiesHtml, esc, REGISTER_PATH, PUBLIC_PATH, PUBLIC_END_PATH, COOKIES_PATH, GUEST_COOKIE } from './pages.js';
import { parseCookies, sign, unsign, cookieHeader } from './session.js';
import { addressFor } from './addresses.js';

export const CANCEL_PATH = '/auth/cancel';
export const AI_PATH = '/api/ai/'; // the ai-research plugin's routes: reached with an AI key instead of a sign-in

/**
 * The account folder name at the start of an AI key (`Authorization: Bearer <id>.<secret>`, made by the
 * ai-research plugin inside that account's bot), or null. The bot itself checks the whole key.
 */
export function aiAccountId(req) {
  const m = /^Bearer\s+([a-z0-9][a-z0-9-]{0,62})\.\S{20,}$/i.exec(String(req.headers.authorization || ''));
  return m ? m[1] : null;
}
const GUEST_HOURS = 12; // a public session's cookie is signed for at most this long

const plain = (res, status, text) => {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
};

/** A short page that loads itself again after a few seconds (a new account's bot is starting). */
export function waitPage(res, text) {
  sendPage(res, 503, 'One moment', `<p>${text} This page reloads by itself.</p>`, { refresh: 5 });
}

const isPage = (req) => req.method === 'GET' && String(req.headers.accept || '').includes('text/html');

/** The fields of a small form body (back=%2Fx&confirm=…). */
async function formOf(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) break; // a form with one or two short fields
  }
  return new URLSearchParams(body);
}

/** The `back` field of a form, only a path on this site. */
function backOf(form) {
  const back = form.get('back') || '/';
  return back.startsWith('/') && !back.startsWith('//') && !back.startsWith('/\\') ? back : '/';
}

/**
 * Cloudflare Access as the sign-in (access.js): the signed token in Cf-Access-Jwt-Assertion names the person.
 * @param verify  async token -> { email } (AccessChecker.verify), throws when not signed in
 */
export function cloudflareAuth(verify, publicUrl) {
  return {
    signOut: '/cdn-cgi/access/logout',
    endSession: () => null, // Cloudflare ends its own session at signOut
    who: (req) => verify(req.headers['cf-access-jwt-assertion']),
    notSignedIn: (req, res, err) => plain(res, 403, `Not signed in (${err.message}). Open ${publicUrl} to sign in with Google through Cloudflare Access.`),
  };
}

/**
 * The gateway's request handler: a request reaches an account's bot only when signed in, for an email that
 * is not blocked and has an account, and (when it has an Origin) only from the ACCOUNTS_PUBLIC_URL address it
 * arrived on (addresses.js: one address, or several separated by commas).
 * A signed-in email without an account gets the Register a new account page; its button (a POST to
 * /auth/register from this site) makes the account (book.js) and starts its bot.
 *
 * Cancel account (the Settings tab's form, POST /auth/cancel with `confirm` = the email) takes the account off
 * the list, stops its bot, sets its files aside (book.cancel) and ends the session.
 *
 * @param auth        who(req) -> { email } (throws when not signed in), notSignedIn(req, res, err), signOut (address),
 *                    endSession() -> Set-Cookie header(s) that sign out here, or null,
 *                    and optional routes(req, res) -> true when it answered (google.js sign-in addresses);
 *                    cloudflareAuth(verify) when only `verify` is given
 * @param book        AccountBook: look(email) / find(email) -> { account, created } | { missing } | { refused }
 * The cookie policy (/auth/cookies) is open to everyone.
 *
 * Public access (only when `open` is given, Google sign-in by the gateway): the sign-in page's button (a POST to
 * /auth/public from this site) starts a fresh paper-only bot (guests.js), gives the browser a signed
 * browser-session cookie naming it and goes back to the page it came from (the form's `back`); requests with
 * that cookie go to that bot. /auth/public/end stops it.
 *
 * @param publicUrl   the address people open, e.g. https://bot.example.com
 * @param publicUrls  optional: every address people may open, the main one first (default [publicUrl])
 * @param open        optional { guests: GuestBook, secret (signs the cookie), idleMinutes, now }
 */
export function makeGateway({ auth, verify, book, publicUrl, publicUrls = [publicUrl], max, open = null, forward = forwardToBot }) {
  const signIn = auth || cloudflareAuth(verify, publicUrl);
  const here = (req) => addressFor(req, publicUrls); // the address this request arrived on
  const now = () => (open?.now ? open.now() : Date.now());
  return async (req, res) => {
    const path = req.url.split('?')[0];
    if (req.method === 'GET' && path === COOKIES_PATH) return sendPage(res, 200, 'Cookie policy', cookiesHtml({ publicAccess: !!open, idleMinutes: open?.idleMinutes }));
    if (path.startsWith(AI_PATH) && aiAccountId(req)) return aiRoute(req, res);
    if (open && await guestRoutes(req, res, path)) return;
    if (signIn.routes && await signIn.routes(req, res)) return;
    let email;
    try {
      ({ email } = await signIn.who(req));
    } catch (err) {
      return signIn.notSignedIn(req, res, err);
    }
    const origin = req.headers.origin;
    const address = here(req);
    if (origin && origin !== address) return plain(res, 403, 'Blocked: this request came from another website');
    if (req.method === 'POST' && path === CANCEL_PATH) return cancel(req, res, email);
    const register = req.method === 'POST' && path === REGISTER_PATH;
    // registering must come from this site's own form (a browser always sends Origin with a form POST)
    if (register && origin !== address) return plain(res, 403, 'Blocked: register from the bot\'s own page');
    const found = register ? book.find(email) : book.look(email);
    if (found.refused === 'blocked') return plain(res, 403, `${email} cannot use this bot. Ask the owner if this is a mistake.`);
    if (found.refused === 'leaving') return plain(res, 409, `The account for ${email} is still being cancelled. Try again in a minute.`);
    if (found.refused === 'full') return plain(res, 503, `This bot has no room for another account (${max} at most). Ask the owner.`);
    if (register) {
      res.writeHead(303, { location: backOf(await formOf(req)), 'cache-control': 'no-store' }); // its bot is starting there
      return res.end();
    }
    if (found.missing) {
      if (!isPage(req)) return plain(res, 403, `There is no account for ${email} yet. Open ${address} to register one.`);
      return sendPage(res, 200, 'Register a new account', registerHtml({ email, back: req.url, signOut: signIn.signOut || '/' }));
    }
    forward(req, res, found.account);
  };

  /**
   * An AI (a custom GPT, the research script, the MCP server) with an AI key: no sign-in, straight to the bot of the
   * account named at the start of the key; that bot checks the key and answers only its read-only /api/ai/ routes.
   */
  function aiRoute(req, res) {
    const origin = req.headers.origin;
    if (origin && origin !== here(req)) return plain(res, 403, 'Blocked: this request came from another website');
    const account = book.byId?.(aiAccountId(req));
    if (!account) {
      res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ success: false, message: 'Wrong AI key: make one in the ai-research plugin\'s Settings dialog of your account.' }));
    }
    req.headers['x-forwarded-for'] = req.socket?.remoteAddress || ''; // the bot counts requests per caller (ai-research auth.js)
    forward(req, res, account);
  }

  /** Public access: start, end, or pass a request to the visitor's public bot. true = answered. */
  async function guestRoutes(req, res, path) {
    const { guests, secret } = open;
    const id = unsign(parseCookies(req.headers.cookie)[GUEST_COOKIE], secret, now())?.id;
    const address = here(req);
    const secure = address.startsWith('https://');
    const clear = cookieHeader(GUEST_COOKIE, '', { maxAgeS: 0, secure });
    if (req.method === 'POST' && path === PUBLIC_PATH) {
      if (req.headers.origin !== address) return plain(res, 403, 'Blocked: start public access from the bot\'s own sign-in page'), true;
      if (id) guests.end(id); // each public access starts afresh
      const made = guests.start();
      if (made.refused) return sendPage(res, 503, 'Public access', `<p>Every public place is in use right now (${guests.max} at most). Try again in a few minutes.</p><a class="btn other" href="/">Back</a>`, { cookies: clear }), true;
      const value = sign({ id: made.guest.id, exp: now() + GUEST_HOURS * 3_600_000 }, secret);
      res.writeHead(303, { location: backOf(await formOf(req)), 'cache-control': 'no-store', 'set-cookie': cookieHeader(GUEST_COOKIE, value, { secure }) });
      return res.end(), true;
    }
    if (path === PUBLIC_END_PATH) {
      if (id) guests.end(id);
      sendPage(res, 200, 'Session ended', `<h1>Public session ended</h1><p>Its paper account and trades are deleted from the server. Your assets and strategies stay in this browser for the next public session.</p><a class="btn main" href="/">Back to sign in</a>`, { cookies: clear });
      return true;
    }
    if (!id) return false;
    const guest = guests.find(id);
    if (!guest) {
      // stopped meanwhile (unused, or the gateway restarted): the cookie goes, the visitor starts again
      if (isPage(req)) sendPage(res, 200, 'Session ended', `<p>Your public session has ended, so its paper account is gone. Your assets and strategies are still in this browser.</p><a class="btn main" href="/">Start again</a>`, { cookies: clear });
      else plain(res, 410, 'The public session has ended. Open the bot again to start a new one.');
      return true;
    }
    const origin = req.headers.origin;
    if (origin && origin !== address) return plain(res, 403, 'Blocked: this request came from another website'), true;
    const done = guests.visit(guest); // a public bot with no open request for a while is stopped (guests.js)
    res.on('close', done);
    forward(req, res, guest);
    return true;
  }

  async function cancel(req, res, email) {
    // only this site's own form, and only with the email typed again
    if (req.headers.origin !== here(req)) return plain(res, 403, 'Blocked: cancel from the bot\'s own Settings tab');
    const typed = String((await formOf(req)).get('confirm') || '').trim().toLowerCase();
    if (typed !== email) return sendPage(res, 400, 'Cancel account', `<p>The email you typed does not match ${esc(email)}, so nothing was cancelled.</p><a class="btn other" href="/">Back to the bot</a>`);
    if (!book.cancel(email)) return sendPage(res, 404, 'Cancel account', `<p>There is no account for ${esc(email)}.</p>`);
    const out = signIn.endSession?.(req) || undefined;
    sendPage(res, 200, 'Account cancelled', `<h1>Account cancelled</h1><p>The account for <b>${esc(email)}</b> is cancelled and its bot is stopped. Its files are kept aside on the server, so the owner can bring them back.</p><a class="btn other" href="${esc(signIn.signOut || '/')}">Sign out</a>`, { cookies: out });
  }
}
