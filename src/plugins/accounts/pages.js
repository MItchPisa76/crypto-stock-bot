/**
 * The gateway's own small pages: sign in, register a new account, one moment. Plain HTML, no scripts.
 * Any text that comes from outside (an email, an address) goes through esc().
 */

export const SIGN_IN_PATH = '/auth/sign-in';
export const REGISTER_PATH = '/auth/register';

/** Text into the page as text, never as HTML. */
export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `body{font-family:system-ui,sans-serif;background:#f4f4ef;color:#1b2430;display:grid;place-items:center;min-height:90vh;margin:0}
main{background:#fff;border:1px solid #dcdcd2;border-radius:12px;padding:28px 32px;max-width:380px;width:100%;box-shadow:0 2px 8px #0001}
h1{font-size:20px;margin:0 0 6px}p{margin:8px 0 18px;color:#4a5563;line-height:1.4}
.btn{display:block;box-sizing:border-box;width:100%;text-align:center;padding:11px;border-radius:8px;font-size:15px;text-decoration:none;margin:10px 0;cursor:pointer;font-family:inherit}
.main{background:#1b2430;color:#fff;border:1px solid #1b2430}.other{background:#fff;color:#1b2430;border:1px solid #b9bcb0}
.small{font-size:13px;text-align:center}`;

/** A whole page with a status code; `cookies` = Set-Cookie header(s). */
export function sendPage(res, status, title, body, { cookies, refresh } = {}) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
    ...(refresh ? { 'retry-after': String(refresh) } : {}),
    ...(cookies ? { 'set-cookie': cookies } : {}),
  });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${refresh ? `<meta http-equiv="refresh" content="${refresh}">` : ''}<title>${esc(title)}</title><style>${STYLE}</style><main>${body}</main></html>`);
}

/** Google sign-in by the gateway: Sign in, or Register a new account (both through Google). */
export function signInHtml({ signIn, register }) {
  return `<h1>Sign in</h1><p>Use your Google account. Each account has its own strategies, settings and portfolio.</p>
<a class="btn main" href="${esc(signIn)}">Sign in with Google</a>
<a class="btn other" href="${esc(register)}">Register a new account</a>
<p class="small">New here? Register, then pick the Google account to use.</p>`;
}

/** Signed in, but this email has no account yet: one button makes it (a form, so it is never done by a link). */
export function registerHtml({ email, back, signOut }) {
  return `<h1>Register a new account</h1><p>There is no account for <b>${esc(email)}</b> yet. Registering gives it its own bot, with its own strategies, settings and paper portfolio.</p>
<form method="post" action="${REGISTER_PATH}"><input type="hidden" name="back" value="${esc(back)}">
<button class="btn main" type="submit">Register a new account</button></form>
<a class="btn other" href="${esc(signOut)}">Use another Google account</a>`;
}
