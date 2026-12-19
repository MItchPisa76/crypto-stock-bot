import crypto from 'node:crypto';

// Test helper: an RSA key like Cloudflare's and tokens signed with it.
export function makeKey(kid = 'k1') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' } };
}

const part = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

export function signToken(key, claims, header = {}) {
  const head = part({ alg: 'RS256', kid: key.jwk.kid, typ: 'JWT', ...header });
  const body = part(claims);
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key.privateKey).toString('base64url');
  return `${head}.${body}.${sig}`;
}

export const TEAM = 'myteam.cloudflareaccess.com';
export const AUD = 'aud-tag-123';
export const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);

export const goodClaims = (extra = {}) => ({
  iss: `https://${TEAM}`, aud: [AUD], email: 'Mitch@Example.com',
  iat: NOW / 1000 - 10, nbf: NOW / 1000 - 10, exp: NOW / 1000 + 3600, ...extra,
});
