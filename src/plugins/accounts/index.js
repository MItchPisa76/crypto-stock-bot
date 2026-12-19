/**
 * accounts plugin, the part inside each bot: tells the dashboard which account this bot belongs to.
 * The gateway (gateway.js, started by `npm run accounts`) gives every account's bot ACCOUNT_EMAIL;
 * a bot started the usual way has none: GET /api/account answers { email: null } and the status has no
 * `account` field, so the top bar and the Settings tab show nothing.
 * Inside an account bot GET /api/account also gives what the Settings tab's Account panel shows.
 */
import path from 'node:path';
import { dataDir } from '../../dataDir.js';

/** What the Account panel shows; null fields stay out of the answer of a bot without the gateway. */
export function accountInfo(env = process.env) {
  const email = env.ACCOUNT_EMAIL || null;
  if (!email) return { email: null };
  return {
    email,
    signIn: env.ACCOUNT_SIGN_OUT ? 'google' : 'cloudflare', // the gateway's own Google sign-in sets ACCOUNT_SIGN_OUT
    realMoney: env.LIVE_TRADING === 'true', // the gateway sets false unless the owner listed the email (ACCOUNTS_LIVE)
    folder: path.dirname(path.resolve(dataDir())), // <ACCOUNTS_DIR>/<id>
  };
}

export default function register(api) {
  const email = process.env.ACCOUNT_EMAIL || null;
  api.panel({ id: 'top-bar', label: 'Account' });
  api.panel({ id: 'settings-section', label: 'Account' });
  const signOut = process.env.ACCOUNT_SIGN_OUT || null; // set by the gateway when it signs people in itself
  if (email) api.status('account', () => (signOut ? { email, signOut } : { email }));
  api.route('get', '/account', (req, res) => res.json(accountInfo()));
}
