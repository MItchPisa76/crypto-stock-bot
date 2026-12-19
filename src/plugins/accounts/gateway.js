import { forward as forwardToBot } from './proxy.js';

const plain = (res, status, text) => {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
};

/** A short page that loads itself again after a few seconds (a new account's bot is starting). */
export function waitPage(res, text) {
  res.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '5' });
  res.end(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>One moment</title><p style="font-family:sans-serif">${text} This page reloads by itself.</p>`);
}

/**
 * Cloudflare Access as the sign-in (access.js): the signed token in Cf-Access-Jwt-Assertion names the person.
 * @param verify  async token -> { email } (AccessChecker.verify), throws when not signed in
 */
export function cloudflareAuth(verify, publicUrl) {
  return {
    who: (req) => verify(req.headers['cf-access-jwt-assertion']),
    notSignedIn: (req, res, err) => plain(res, 403, `Not signed in (${err.message}). Open ${publicUrl} to sign in with Google through Cloudflare Access.`),
  };
}

/**
 * The gateway's request handler: a request reaches an account's bot only when signed in, for an email that
 * is not blocked, and (when it has an Origin) only from ACCOUNTS_PUBLIC_URL.
 * The first visit of a new email creates its account (book.js) and shows a page that reloads itself.
 *
 * @param auth        who(req) -> { email } (throws when not signed in), notSignedIn(req, res, err), and
 *                    optional routes(req, res) -> true when it answered (google.js sign-in addresses);
 *                    cloudflareAuth(verify) when only `verify` is given
 * @param book        AccountBook: find(email) -> { account, created } | { refused }
 * @param publicUrl   the address people open, e.g. https://bot.example.com
 */
export function makeGateway({ auth, verify, book, publicUrl, max, forward = forwardToBot }) {
  const signIn = auth || cloudflareAuth(verify, publicUrl);
  return async (req, res) => {
    if (signIn.routes && await signIn.routes(req, res)) return;
    let email;
    try {
      ({ email } = await signIn.who(req));
    } catch (err) {
      return signIn.notSignedIn(req, res, err);
    }
    const origin = req.headers.origin;
    if (origin && origin !== publicUrl) return plain(res, 403, 'Blocked: this request came from another website');
    const found = book.find(email);
    if (found.refused === 'blocked') return plain(res, 403, `${email} cannot use this bot. Ask the owner if this is a mistake.`);
    if (found.refused === 'full') return plain(res, 503, `This bot has no room for another account (${max} at most). Ask the owner.`);
    if (found.created) return waitPage(res, `Setting up your account (${email}).`);
    forward(req, res, found.account);
  };
}
