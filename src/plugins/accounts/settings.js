import { parseEmails } from './accountList.js';

/**
 * The gateway's settings, read from its .env and environment (cli.js). Never copied into a bot.
 * @returns { settings, missing: [names that must be set], mode: 'cloudflare' | 'google' | 'none' (normal bot), cloudflare }
 */
export function gatewaySettings(env) {
  const settings = {
    teamDomain: (env.CF_ACCESS_TEAM_DOMAIN || '').trim(),
    aud: (env.CF_ACCESS_AUD || '').trim(),
    publicUrl: (env.ACCOUNTS_PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    allowed: parseEmails(env.ACCOUNTS_ALLOWED), // optional: when set, only these emails
    live: parseEmails(env.ACCOUNTS_LIVE),
    deny: parseEmails(env.ACCOUNTS_DENY), // blocked emails; everyone else who signs in gets an account
    max: Number(env.ACCOUNTS_MAX) || 20, // each account is a bot process on this computer
    dir: env.ACCOUNTS_DIR || 'accounts',
    firstPort: Number(env.ACCOUNTS_FIRST_PORT) || 3101,
    port: Number(env.PORT) || 3000,
    host: env.HOST || '127.0.0.1',
    googleId: (env.GOOGLE_CLIENT_ID || '').trim(), // the gateway's own Google sign-in, used without Cloudflare
    googleSecret: (env.GOOGLE_CLIENT_SECRET || '').trim(),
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
  return { settings, missing, cloudflare, mode };
}
