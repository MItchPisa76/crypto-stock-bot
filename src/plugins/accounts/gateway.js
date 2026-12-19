import { forward as forwardToBot } from './proxy.js';
import { sendPage, registerHtml, REGISTER_PATH } from './pages.js';

const plain = (res, status, text) => {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
};

/** A short page that loads itself again after a few seconds (a new account's bot is starting). */
export function waitPage(res, text) {
  sendPage(res, 503, 'One moment', `<p>${text} This page reloads by itself.</p>`, { refresh: 5 });
}

const isPage = (req) => req.method === 'GET' && String(req.headers.accept || '').includes('text/html');

/** The `back` field of a small form body (back=%2Fx), only a path on this site. */
async function backFrom(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) break; // a form with one short field
  }
  const back = new URLSearchParams(body).get('back') || '/';
  return back.startsWith('/') && !back.startsWith('//') && !back.startsWith('/\\') ? back : '/';
}

/**
 * Cloudflare Access as the sign-in (access.js): the signed token in Cf-Access-Jwt-Assertion names the person.
 * @param verify  async token -> { email } (AccessChecker.verify), throws when not signed in
 */
export function cloudflareAuth(verify, publicUrl) {
  return {
    signOut: '/cdn-cgi/access/logout',
    who: (req) => verify(req.headers['cf-access-jwt-assertion']),
    notSignedIn: (req, res, err) => plain(res, 403, `Not signed in (${err.message}). Open ${publicUrl} to sign in with Google through Cloudflare Access.`),
  };
}

/**
 * The gateway's request handler: a request reaches an account's bot only when signed in, for an email that
 * is not blocked and has an account, and (when it has an Origin) only from ACCOUNTS_PUBLIC_URL.
 * A signed-in email without an account gets the Register a new account page; its button (a POST to
 * /auth/register from this site) makes the account (book.js) and starts its bot.
 *
 * @param auth        who(req) -> { email } (throws when not signed in), notSignedIn(req, res, err), signOut (address),
 *                    and optional routes(req, res) -> true when it answered (google.js sign-in addresses);
 *                    cloudflareAuth(verify) when only `verify` is given
 * @param book        AccountBook: look(email) / find(email) -> { account, created } | { missing } | { refused }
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
    const register = req.method === 'POST' && req.url.split('?')[0] === REGISTER_PATH;
    // registering must come from this site's own form (a browser always sends Origin with a form POST)
    if (register && origin !== publicUrl) return plain(res, 403, 'Blocked: register from the bot\'s own page');
    const found = register ? book.find(email) : book.look(email);
    if (found.refused === 'blocked') return plain(res, 403, `${email} cannot use this bot. Ask the owner if this is a mistake.`);
    if (found.refused === 'full') return plain(res, 503, `This bot has no room for another account (${max} at most). Ask the owner.`);
    if (register) {
      res.writeHead(303, { location: await backFrom(req), 'cache-control': 'no-store' }); // its bot is starting there
      return res.end();
    }
    if (found.missing) {
      if (!isPage(req)) return plain(res, 403, `There is no account for ${email} yet. Open ${publicUrl} to register one.`);
      return sendPage(res, 200, 'Register a new account', registerHtml({ email, back: req.url, signOut: signIn.signOut || '/' }));
    }
    forward(req, res, found.account);
  };
}
