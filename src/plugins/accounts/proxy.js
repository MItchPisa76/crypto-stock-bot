import http from 'node:http';

// the gateway's own cookies (google.js, gateway.js): a bot never needs them
const GATEWAY_COOKIES = ['bot_session=', 'bot_guest='];

/** The Cookie header without the gateway's own cookies (bot_session, bot_guest), '' when nothing is left. */
export function withoutSession(header) {
  return String(header || '').split(';').map((c) => c.trim()).filter((c) => c && !GATEWAY_COOKIES.some((n) => c.startsWith(n))).join('; ');
}

/**
 * Passes one request to an account's bot on this computer and streams the answer back
 * (the live updates are a long Server-Sent Events answer, so nothing is buffered).
 */
export function forward(req, res, account) {
  const headers = { ...req.headers, host: `127.0.0.1:${account.port}` };
  delete headers['cf-access-jwt-assertion']; // the bot does not need the sign-in token
  const cookie = withoutSession(headers.cookie); // nor the gateway's own cookies (google.js, gateway.js)
  if (cookie) headers.cookie = cookie; else delete headers.cookie;
  // The gateway already checked the Origin against ACCOUNTS_PUBLIC_URL; the bot only allows its own address.
  if (headers.origin) headers.origin = `http://localhost:${account.port}`;
  const upstream = http.request({ host: '127.0.0.1', port: account.port, method: req.method, path: req.url, headers }, (answer) => {
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  upstream.on('error', () => {
    if (res.headersSent) return res.end();
    res.writeHead(502, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '5' });
    res.end('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>One moment</title><p style="font-family:sans-serif">Your bot is starting. This page reloads by itself.</p>');
  });
  res.on('close', () => upstream.destroy()); // the browser left (or the answer ended)
  req.pipe(upstream);
}
