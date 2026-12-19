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
 * The gateway's request handler: a request reaches an account's bot only with a good Cloudflare Access
 * token, for an email that is not blocked, and (when it has an Origin) only from ACCOUNTS_PUBLIC_URL.
 * The first visit of a new email creates its account (book.js) and shows a page that reloads itself.
 *
 * @param verify      async token -> { email } (access.js AccessChecker), throws when not signed in
 * @param book        AccountBook: find(email) -> { account, created } | { refused }
 * @param publicUrl   the address people open, e.g. https://bot.example.com
 */
export function makeGateway({ verify, book, publicUrl, max, forward = forwardToBot }) {
  return async (req, res) => {
    let email;
    try {
      ({ email } = await verify(req.headers['cf-access-jwt-assertion']));
    } catch (err) {
      return plain(res, 403, `Not signed in (${err.message}). Open ${publicUrl} to sign in with Google through Cloudflare Access.`);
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
