import { parseEmails } from './accountList.js';

/**
 * The gateway's settings, read from its .env and environment (cli.js). Never copied into a bot.
 * @returns { settings, missing: [names that must be set] }
 */
export function gatewaySettings(env) {
  const settings = {
    teamDomain: (env.CF_ACCESS_TEAM_DOMAIN || '').trim(),
    aud: (env.CF_ACCESS_AUD || '').trim(),
    publicUrl: (env.ACCOUNTS_PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    allowed: parseEmails(env.ACCOUNTS_ALLOWED),
    live: parseEmails(env.ACCOUNTS_LIVE),
    dir: env.ACCOUNTS_DIR || 'accounts',
    firstPort: Number(env.ACCOUNTS_FIRST_PORT) || 3101,
    port: Number(env.PORT) || 3000,
    host: env.HOST || '127.0.0.1',
  };
  const missing = [];
  if (!settings.teamDomain) missing.push('CF_ACCESS_TEAM_DOMAIN');
  if (!settings.aud) missing.push('CF_ACCESS_AUD');
  if (!settings.publicUrl) missing.push('ACCOUNTS_PUBLIC_URL');
  if (!settings.allowed.length) missing.push('ACCOUNTS_ALLOWED');
  return { settings, missing };
}
