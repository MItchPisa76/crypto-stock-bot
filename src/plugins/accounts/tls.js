import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

/**
 * Optional HTTPS by the gateway itself, without a proxy in front (ACCOUNTS_TLS_CERT / ACCOUNTS_TLS_KEY = the
 * certificate and key files, e.g. certbot's fullchain.pem and privkey.pem). Google accepts an http:// sign-in
 * address only for localhost, so a gateway reached from the internet needs HTTPS.
 * Without the two files the gateway stays plain http, as before.
 * With them, a plain http:// request on the same port is sent on to the same address in https:// (a browser that
 * still remembers http:// would otherwise get an empty answer).
 */

export const RELOAD_MS = 12 * 3_600_000; // certbot renews the files in place; read them again twice a day

/** The certificate and key read from their files, or null when HTTPS is not set up. */
export function tlsFiles({ tlsCert, tlsKey }, read = fs.readFileSync) {
  if (!tlsCert || !tlsKey) return null;
  return { cert: read(tlsCert), key: read(tlsKey) };
}

const TLS_HANDSHAKE = 0x16; // the first byte of every TLS connection; plain HTTP starts with a letter

/**
 * The gateway's server: plain http without the files, as before. With them, one port for both: a connection
 * that starts a TLS handshake goes to the https server, any other gets a redirect to https:// (redirectToHttps).
 * The returned server's `tls` is the https server; its files are read again every RELOAD_MS, so a renewed
 * certificate is used without a restart; a failed read keeps the one in use and says why.
 */
export function makeServer(settings, handler, { read = fs.readFileSync, log = console } = {}) {
  const files = tlsFiles(settings, read);
  if (!files) return http.createServer(handler);
  const secure = https.createServer(files, handler);
  const plain = http.createServer(redirectToHttps);
  const door = net.createServer((socket) => {
    // look at the first byte only, then hand the whole connection, that byte included, to the right server
    socket.once('data', (first) => {
      socket.pause();
      socket.unshift(first);
      (first[0] === TLS_HANDSHAKE ? secure : plain).emit('connection', socket);
      process.nextTick(() => socket.resume());
    });
    socket.on('error', () => socket.destroy()); // a client that hangs up early is not the gateway's problem
  });
  door.tls = secure;
  const timer = setInterval(() => reloadTls(secure, settings, { read, log }), RELOAD_MS);
  timer.unref();
  door.on('close', () => clearInterval(timer));
  return door;
}

/** A plain http:// request: the same address and page in https:// (308 keeps a form POST a POST). */
export function redirectToHttps(req, res) {
  const host = req.headers.host;
  if (!host) {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Open this address with https://');
  }
  res.writeHead(308, { location: `https://${host}${req.url}`, 'cache-control': 'no-store' });
  res.end();
}

/** Read the files again into a running https server; false (and a log line) when that fails. */
export function reloadTls(server, settings, { read = fs.readFileSync, log = console } = {}) {
  try {
    server.setSecureContext(tlsFiles(settings, read));
    return true;
  } catch (err) {
    log.error(`Accounts: could not read the HTTPS certificate again (${err.message}); the current one stays in use.`);
    return false;
  }
}
