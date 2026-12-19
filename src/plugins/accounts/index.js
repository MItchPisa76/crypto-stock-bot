/**
 * accounts plugin, the part inside each bot: tells the dashboard which account this bot belongs to.
 * The gateway (gateway.js, started by `npm run accounts`) gives every account's bot ACCOUNT_EMAIL;
 * a bot started the usual way has none: GET /api/account answers { email: null } and the status has no
 * `account` field, so the top bar shows nothing.
 */
export default function register(api) {
  const email = process.env.ACCOUNT_EMAIL || null;
  api.panel({ id: 'top-bar', label: 'Account' });
  const signOut = process.env.ACCOUNT_SIGN_OUT || null; // set by the gateway when it signs people in itself
  if (email) api.status('account', () => (signOut ? { email, signOut } : { email }));
  api.route('get', '/account', (req, res) => res.json({ email }));
}
