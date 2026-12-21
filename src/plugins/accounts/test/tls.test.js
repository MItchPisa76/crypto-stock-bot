// HTTPS by the gateway itself (tls.js). The certificate in fixtures/ is a self-signed one made for these tests
// only (CN=localhost, no secret); no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tlsFiles, makeServer, reloadTls, redirectToHttps } from '../tls.js';
import { gatewaySettings } from '../settings.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CERT = path.join(here, 'fixtures', 'test-cert.pem');
const KEY = path.join(here, 'fixtures', 'test-key.pem');
const quiet = { error: () => {} };

test('gatewaySettings: ACCOUNTS_TLS_CERT and ACCOUNTS_TLS_KEY go together', () => {
  const base = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's', ACCOUNTS_PUBLIC_URL: 'https://b.example' };
  assert.deepEqual(gatewaySettings(base).missing, []);
  assert.equal(gatewaySettings(base).settings.tlsCert, '');
  assert.deepEqual(gatewaySettings({ ...base, ACCOUNTS_TLS_CERT: '/c.pem' }).missing, ['ACCOUNTS_TLS_KEY']);
  assert.deepEqual(gatewaySettings({ ...base, ACCOUNTS_TLS_KEY: '/k.pem' }).missing, ['ACCOUNTS_TLS_CERT']);
  const both = gatewaySettings({ ...base, ACCOUNTS_TLS_CERT: ' /c.pem ', ACCOUNTS_TLS_KEY: '/k.pem' });
  assert.deepEqual([both.missing, both.settings.tlsCert, both.settings.tlsKey], [[], '/c.pem', '/k.pem']);
});

test('tlsFiles: null without both files, else their contents', () => {
  assert.equal(tlsFiles({ tlsCert: '', tlsKey: '' }), null);
  assert.equal(tlsFiles({ tlsCert: CERT, tlsKey: '' }), null);
  const files = tlsFiles({ tlsCert: CERT, tlsKey: KEY });
  assert.match(files.cert.toString(), /BEGIN CERTIFICATE/);
  assert.match(files.key.toString(), /PRIVATE KEY/);
  assert.throws(() => tlsFiles({ tlsCert: '/no/such.pem', tlsKey: KEY }), /ENOENT/);
});

test('makeServer: plain http without the files, as before', () => {
  const server = makeServer({ tlsCert: '', tlsKey: '' }, () => {});
  assert.ok(server instanceof http.Server);
  assert.ok(!(server instanceof https.Server));
});

test('makeServer: https with the files; the gateway answers over TLS, plain http on the same port goes to https', async () => {
  const server = makeServer({ tlsCert: CERT, tlsKey: KEY }, (req, res) => res.end('gateway'), { log: quiet });
  assert.ok(server.tls instanceof https.Server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const text = await new Promise((resolve, reject) => {
      https.get({ host: '127.0.0.1', port, servername: 'localhost', ca: fs.readFileSync(CERT) }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve(body));
      }).on('error', reject);
    });
    assert.equal(text, 'gateway');
    const plain = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/portfolio?x=1', headers: { host: 'bot.example.com:1010' } }, (res) => {
        res.resume();
        resolve(res);
      }).on('error', reject);
    });
    assert.equal(plain.statusCode, 308);
    assert.equal(plain.headers.location, 'https://bot.example.com:1010/portfolio?x=1');
  } finally {
    server.close();
  }
});

test('redirectToHttps: no Host header = a plain 400, no redirect', () => {
  const sent = {};
  redirectToHttps({ headers: {}, url: '/' }, { writeHead: (status, headers) => Object.assign(sent, { status, headers }), end: (text) => { sent.text = text; } });
  assert.equal(sent.status, 400);
  assert.match(sent.text, /https:\/\//);
});

test('reloadTls: a renewed certificate is read again; a failed read keeps the current one', () => {
  const server = makeServer({ tlsCert: CERT, tlsKey: KEY }, () => {}, { log: quiet });
  assert.equal(reloadTls(server.tls, { tlsCert: CERT, tlsKey: KEY }, { log: quiet }), true);
  const said = [];
  assert.equal(reloadTls(server.tls, { tlsCert: '/gone.pem', tlsKey: KEY }, { log: { error: (m) => said.push(m) } }), false);
  assert.match(said[0], /current one stays in use/);
  server.close();
});
