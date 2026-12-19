/**
 * accounts plugin, the part inside each bot: tells the dashboard which account this bot belongs to.
 * The gateway (gateway.js, started by `npm run accounts`) gives every account's bot ACCOUNT_EMAIL;
 * a bot started the usual way has none, and the answer is { email: null }.
 */
export default function register(api) {
  api.route('get', '/account', (req, res) => res.json({ email: process.env.ACCOUNT_EMAIL || null }));
}
