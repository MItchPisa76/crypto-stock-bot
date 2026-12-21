import { parseEmails } from './accountList.js';
import { parseAddresses } from './addresses.js';

/**
 * The gateway's settings, read from its .env and environment (cli.js). Never copied into a bot.
 * @returns { settings, missing: [names that must be set], mode: 'cloudflare' | 'google' | 'none' (normal bot), cloudflare }
 */
export function gatewaySettings(env) {
  const publicUrls = parseAddresses(env.ACCOUNTS_PUBLIC_URL); // one address, or several separated by commas
  const settings = {
    teamDomain: (env.CF_ACCESS_TEAM_DOMAIN || '').trim(),
    aud: (env.CF_ACCESS_AUD || '').trim(),
    publicUrl: publicUrls[0] || '', // the main address
    publicUrls, // every address people may open; each is answered on its own (addresses.js)
    allowed: parseEmails(env.ACCOUNTS_ALLOWED), // optional: when set, only these emails
    live: parseEmails(env.ACCOUNTS_LIVE),
    deny: parseEmails(env.ACCOUNTS_DENY), // blocked emails; everyone else who signs in gets an account
    max: Number(env.ACCOUNTS_MAX) || 20, // each account is a bot process on this computer
    dir: env.ACCOUNTS_DIR || 'accounts',
    firstPort: Number(env.ACCOUNTS_FIRST_PORT) || 3101,
    port: Number(env.PORT) || 3000,
    host: env.HOST || '127.0.0.1',
    // optional HTTPS by the gateway itself (tls.js): certificate and key files, e.g. from certbot
    tlsCert: (env.ACCOUNTS_TLS_CERT || '').trim(),
    tlsKey: (env.ACCOUNTS_TLS_KEY || '').trim(),
    googleId: (env.GOOGLE_CLIENT_ID || '').trim(), // the gateway's own Google sign-in, used without Cloudflare
    googleSecret: (env.GOOGLE_CLIENT_SECRET || '').trim(),
    // Public access (paper only) on the sign-in page: on unless ACCOUNTS_PUBLIC=false; only with the gateway's own
    // Google sign-in (Cloudflare Access lets nobody reach the gateway without signing in)
    publicAccess: String(env.ACCOUNTS_PUBLIC ?? '').trim().toLowerCase() !== 'false',
    publicMax: Number(env.ACCOUNTS_PUBLIC_MAX) || 5, // public bots at the same time, each a process
    publicFirstPort: Number(env.ACCOUNTS_PUBLIC_FIRST_PORT) || 3201,
    publicIdleMinutes: Number(env.ACCOUNTS_PUBLIC_IDLE_MINUTES) || 15, // stopped this long after the tab is closed
  };
  // Cloudflare first (set up once either of its two values is given), else Google sign-in by the gateway itself,
  // else 'none' = the normal bot. The chosen way must then have everything it needs.
  const cloudflare = !!(settings.teamDomain || settings.aud);
  const google = !cloudflare && !!(settings.googleId || settings.googleSecret);
  const mode = cloudflare ? 'cloudflare' : google ? 'google' : 'none';
  const missing = [];
  if (cloudflare && !settings.teamDomain) missing.push('CF_ACCESS_TEAM_DOMAIN');
  if (cloudflare && !settings.aud) missing.push('CF_ACCESS_AUD');
  if (google && !settings.googleId) missing.push('GOOGLE_CLIENT_ID');
  if (google && !settings.googleSecret) missing.push('GOOGLE_CLIENT_SECRET');
  if (mode !== 'none' && !settings.publicUrl) missing.push('ACCOUNTS_PUBLIC_URL');
  // HTTPS needs both files: one without the other is a mistake, not plain http
  if (mode !== 'none' && settings.tlsCert && !settings.tlsKey) missing.push('ACCOUNTS_TLS_KEY');
  if (mode !== 'none' && settings.tlsKey && !settings.tlsCert) missing.push('ACCOUNTS_TLS_CERT');
  return { settings, missing, cloudflare, mode };
}
