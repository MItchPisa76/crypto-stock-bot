import { forward as forwardToBot } from './proxy.js';

const plain = (res, status, text) => {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
};

/**
 * The gateway's request handler: a request reaches an account's bot only with a good Cloudflare Access
 * token for an allowed email, and (when it has an Origin) only from ACCOUNTS_PUBLIC_URL.
 *
 * @param verify      async token -> { email } (access.js AccessChecker), throws when not signed in
 * @param accounts    () => the planned accounts (accountList.js), `allowed` ones are served
 * @param publicUrl   the address people open, e.g. https://bot.example.com
 */
export function makeGateway({ verify, accounts, publicUrl, forward = forwardToBot }) {
  return async (req, res) => {
    let email;
    try {
      ({ email } = await verify(req.headers['cf-access-jwt-assertion']));
    } catch (err) {
      return plain(res, 403, `Not signed in (${err.message}). Open ${publicUrl} to sign in with Google through Cloudflare Access.`);
    }
    const account = accounts().find((a) => a.email === email && a.allowed);
    if (!account) return plain(res, 403, `${email} has no account on this bot. Ask the owner to add it to ACCOUNTS_ALLOWED.`);
    const origin = req.headers.origin;
    if (origin && origin !== publicUrl) return plain(res, 403, 'Blocked: this request came from another website');
    forward(req, res, account);
  };
}
