import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';

/**
 * Optional HTTPS by the gateway itself, without a proxy in front (ACCOUNTS_TLS_CERT / ACCOUNTS_TLS_KEY = the
 * certificate and key files, e.g. certbot's fullchain.pem and privkey.pem). Google accepts an http:// sign-in
 * address only for localhost, so a gateway reached from the internet needs HTTPS.
 * Without the two files the gateway stays plain http, as before.
 */

export const RELOAD_MS = 12 * 3_600_000; // certbot renews the files in place; read them again twice a day

/** The certificate and key read from their files, or null when HTTPS is not set up. */
export function tlsFiles({ tlsCert, tlsKey }, read = fs.readFileSync) {
  if (!tlsCert || !tlsKey) return null;
  return { cert: read(tlsCert), key: read(tlsKey) };
}

/**
 * The gateway's server: https with the files, else http. With https the files are read again every RELOAD_MS,
 * so a renewed certificate is used without a restart; a failed read keeps the one in use and says why.
 */
export function makeServer(settings, handler, { read = fs.readFileSync, log = console } = {}) {
  const files = tlsFiles(settings, read);
  if (!files) return http.createServer(handler);
  const server = https.createServer(files, handler);
  const timer = setInterval(() => reloadTls(server, settings, { read, log }), RELOAD_MS);
  timer.unref();
  server.on('close', () => clearInterval(timer));
  return server;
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
