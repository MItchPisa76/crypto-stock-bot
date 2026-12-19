import { parseEmails } from './accountList.js';

/**
 * The gateway's settings, read from its .env and environment (cli.js). Never copied into a bot.
 * @returns { settings, missing: [names that must be set], cloudflare: false = none of it set (normal bot) }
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
  };
  // Cloudflare is "set up" once either of its two values is given; then everything it needs must be there
  const cloudflare = !!(settings.teamDomain || settings.aud);
  const missing = [];
  if (!settings.teamDomain) missing.push('CF_ACCESS_TEAM_DOMAIN');
  if (!settings.aud) missing.push('CF_ACCESS_AUD');
  if (!settings.publicUrl) missing.push('ACCOUNTS_PUBLIC_URL');
  return { settings, missing, cloudflare };
}
