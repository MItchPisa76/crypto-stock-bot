/**
 * The gateway's own small pages: sign in, register a new account, one moment. Plain HTML, no scripts.
 * Any text that comes from outside (an email, an address) goes through esc().
 */

export const SIGN_IN_PATH = '/auth/sign-in';
export const REGISTER_PATH = '/auth/register';
export const PUBLIC_PATH = '/auth/public'; // Public access (paper only): a POST starts a public bot
export const PUBLIC_END_PATH = '/auth/public/end'; // End session of a public bot
export const COOKIES_PATH = '/auth/cookies'; // the cookie policy, open to everyone
export const GUEST_COOKIE = 'bot_guest';

/** Text into the page as text, never as HTML. */
export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `body{font-family:system-ui,sans-serif;background:#f4f4ef;color:#1b2430;display:grid;place-items:center;min-height:90vh;margin:0}
main{background:#fff;border:1px solid #dcdcd2;border-radius:12px;padding:28px 32px;max-width:380px;width:100%;box-shadow:0 2px 8px #0001}
h1{font-size:20px;margin:0 0 6px}p{margin:8px 0 18px;color:#4a5563;line-height:1.4}
.btn{display:block;box-sizing:border-box;width:100%;text-align:center;padding:11px;border-radius:8px;font-size:15px;text-decoration:none;margin:10px 0;cursor:pointer;font-family:inherit}
.main{background:#1b2430;color:#fff;border:1px solid #1b2430}.other{background:#fff;color:#1b2430;border:1px solid #b9bcb0}
.small{font-size:13px;text-align:center}.small a{color:inherit}
.policy{max-width:640px}main:has(.policy){max-width:680px}.policy h2{font-size:16px;margin:18px 0 4px}.policy td,.policy th{text-align:left;vertical-align:top;padding:4px 8px 4px 0;font-size:14px}`;

/** The line under every sign-in page: what the site keeps in the browser, and a link to the policy. */
const cookieLine = `<p class="small">This site uses only the cookies it needs to sign you in, no tracking or advertising. <a href="${COOKIES_PATH}">Cookie policy</a></p>`;

/** A whole page with a status code; `cookies` = Set-Cookie header(s). */
export function sendPage(res, status, title, body, { cookies, refresh } = {}) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
    ...(refresh ? { 'retry-after': String(refresh) } : {}),
    ...(cookies ? { 'set-cookie': cookies } : {}),
  });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${refresh ? `<meta http-equiv="refresh" content="${refresh}">` : ''}<title>${esc(title)}</title><style>${STYLE}</style><main>${body}</main></html>`);
}

/**
 * Google sign-in by the gateway: Sign in, or Register a new account (both through Google), and, when
 * `publicAccess` is on, Public access (paper only): a form, so it is never started by a link or an image.
 * `back` = the page the visitor asked for; every way in goes back there.
 */
export function signInHtml({ signIn, register, publicAccess = false, back = '/' }) {
  const guest = publicAccess
    ? `<form method="post" action="${PUBLIC_PATH}"><input type="hidden" name="back" value="${esc(back)}"><button class="btn other" type="submit">Public access (paper only)</button></form>
<p class="small">No sign-in: a fresh paper account each time. Nothing is kept on the server; your assets and strategies stay in this browser.</p>`
    : '';
  return `<h1>Sign in</h1><p>Use your Google account. Each account has its own strategies, settings and portfolio.</p>
<a class="btn main" href="${esc(signIn)}">Sign in with Google</a>
<a class="btn other" href="${esc(register)}">Register a new account</a>
<p class="small">New here? Register, then pick the Google account to use.</p>
${guest}${cookieLine}`;
}

/** The cookie policy: every cookie the gateway sets and what the dashboard keeps in the browser. */
export function cookiesHtml({ publicAccess = false, idleMinutes = 15 } = {}) {
  const guestRow = publicAccess
    ? `<tr><td><b>${GUEST_COOKIE}</b></td><td>Which public (paper only) session is yours.</td><td>Until you close the browser, at most 12 hours</td></tr>`
    : '';
  return `<div class="policy"><h1>Cookie policy</h1>
<p>This site uses only cookies that it needs to work, so they are set without asking. There are no analytics, tracking or advertising cookies, and no cookies from other companies are set here.</p>
<h2>Cookies</h2>
<table><tr><th>Name</th><th>What it is for</th><th>How long</th></tr>
<tr><td><b>bot_session</b></td><td>Keeps you signed in with your Google account. It holds your email, signed by this server so it cannot be changed.</td><td>7 days, or until you sign out</td></tr>
<tr><td><b>bot_signin</b></td><td>Checks that a Google sign-in was started here.</td><td>10 minutes</td></tr>
${guestRow}</table>
<p>All of them are sent only to this site, cannot be read by scripts on the page (HttpOnly), and are sent only over HTTPS when the site uses it. Google sets its own cookies on google.com while you sign in there; see Google's privacy policy.</p>
<h2>Storage in your browser</h2>
<p>The dashboard keeps your choices in this browser's local storage: the shown asset and tab, chart and display options, the dashboard token when you set one${publicAccess ? ', and, with public access, your assets, strategies, signal values and main settings, so the next public session starts with them' : ''}. They never leave the browser except when the dashboard sends them to the bot you are using. Clearing this site's data in the browser removes them.</p>
${publicAccess ? `<h2>Public access</h2>
<p>A public session is a paper-only bot that starts fresh each time. Its data is held in memory on the server only while the session runs, and is deleted when you end the session or about ${idleMinutes} minutes after you close the tab. Nothing of it is saved on the server.</p>` : ''}
<a class="btn other" href="/">Back</a></div>`;
}

/** Signed in, but this email has no account yet: one button makes it (a form, so it is never done by a link). */
export function registerHtml({ email, back, signOut }) {
  return `<h1>Register a new account</h1><p>There is no account for <b>${esc(email)}</b> yet. Registering gives it its own bot, with its own strategies, settings and paper portfolio.</p>
<form method="post" action="${REGISTER_PATH}"><input type="hidden" name="back" value="${esc(back)}">
<button class="btn main" type="submit">Register a new account</button></form>
<a class="btn other" href="${esc(signOut)}">Use another Google account</a>
${cookieLine}`;
}
