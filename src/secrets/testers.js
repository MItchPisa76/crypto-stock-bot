import config from '../config.js';
import { explainError } from '../connections.js';
import { redact } from './redact.js';
import { getVenue } from '../brokers/index.js';

/**
 * "Test connection": one harmless, read-only call per service with the values in use now.
 * Nothing is bought, sold or sent (except a Telegram getMe and an SMTP login check, which change nothing).
 * Results are plain language; raw errors are passed through `redact` so no secret can leak.
 */
const TIMEOUT_MS = 15_000;

function withTimeout(promise, ms = TIMEOUT_MS) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`no answer within ${ms / 1000} s`)), ms); })])
    .finally(() => clearTimeout(t));
}

async function getJson(fetchFn, url, headers = {}) {
  const res = await fetchFn(url, { headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HTTP ${res.status}${body?.message ? `: ${body.message}` : body?.errorMessage ? `: ${body.errorMessage}` : ''}`);
  return body;
}

const OANDA_HOSTS = { practice: 'https://api-fxpractice.oanda.com', live: 'https://api-fxtrade.oanda.com' };

export function makeTesters({ fetchFn = (...a) => fetch(...a), env = process.env, cfg = config, ccxtLoader = () => import('ccxt'), mailer = () => import('nodemailer'), anthropic = () => import('@anthropic-ai/sdk') } = {}) {
  return {
    async alpaca() {
      if (!cfg.stocks.apiKey || !cfg.stocks.secret) return { ok: false, detail: 'Add the paper API key ID and secret key first.' };
      const host = cfg.stocks.paper ? 'https://paper-api.alpaca.markets' : 'https://api.alpaca.markets';
      const clock = await getJson(fetchFn, `${host}/v2/clock`, { 'APCA-API-KEY-ID': cfg.stocks.apiKey, 'APCA-API-SECRET-KEY': cfg.stocks.secret });
      return { ok: true, detail: `Alpaca answered: the market is ${clock.is_open ? 'open' : 'closed'} now.` };
    },
    async oanda() {
      if (!cfg.forex.token) return { ok: false, detail: 'Add the API token first.' };
      const body = await getJson(fetchFn, `${OANDA_HOSTS[cfg.forex.env] || OANDA_HOSTS.practice}/v3/accounts`, { Authorization: `Bearer ${cfg.forex.token}` });
      const n = Array.isArray(body.accounts) ? body.accounts.length : 0;
      return { ok: true, detail: `OANDA accepted the token (${n} account${n === 1 ? '' : 's'}, ${cfg.forex.env}).` };
    },
    async crypto(venue) {
      const { default: ccxt } = await ccxtLoader();
      if (!ccxt.exchanges.includes(venue)) return { ok: false, detail: 'Unknown exchange.' };
      const V = venue.toUpperCase();
      const live = { apiKey: env[`LIVE_${V}_API_KEY`], secret: env[`LIVE_${V}_SECRET`], password: env[`LIVE_${V}_PASSWORD`] };
      const data = venue === 'binance' ? { apiKey: cfg.crypto.apiKey, secret: cfg.crypto.secret } : { apiKey: env[`${V}_API_KEY`], secret: env[`${V}_SECRET`] };
      const keys = live.apiKey && live.secret ? live : data.apiKey && data.secret ? data : null;
      const ex = new ccxt[venue]({ ...(keys || {}), enableRateLimit: true, options: { defaultType: 'spot' } });
      if (keys === data && venue === 'binance' && cfg.crypto.testnet) ex.setSandboxMode(true);
      if (!keys) {
        await ex.loadMarkets();
        return { ok: true, detail: 'No keys saved: public prices work, and paper trading needs nothing more.' };
      }
      await ex.fetchBalance(); // read-only: proves the key without trading
      return { ok: true, detail: `${keys === live ? 'Real-money' : 'Data'} keys accepted (balance read, nothing traded).` };
    },
    async email() {
      if (!cfg.email.user || !cfg.email.pass) return { ok: false, detail: 'Add the email address and app password first.' };
      const { default: nodemailer } = await mailer();
      const t = nodemailer.createTransport({ host: cfg.email.host, port: cfg.email.port, secure: cfg.email.port === 465, auth: { user: cfg.email.user, pass: cfg.email.pass } });
      await t.verify(); // logs in, sends nothing
      t.close?.();
      return { ok: true, detail: `The mail server accepted the login for ${cfg.email.user}. Nothing was sent.` };
    },
    async telegram() {
      if (!cfg.telegram.token) return { ok: false, detail: 'Add the bot token first.' };
      const body = await getJson(fetchFn, `${cfg.telegram.apiBase}/bot${cfg.telegram.token}/getMe`);
      return { ok: true, detail: `Telegram knows the bot as @${String(body?.result?.username || 'unknown').slice(0, 64)}.` };
    },
    async anthropic() {
      if (!env.ANTHROPIC_API_KEY) return { ok: false, detail: 'Add the API key first.' };
      const { default: Anthropic } = await anthropic();
      await new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }).models.list({ limit: 1 });
      return { ok: true, detail: 'The Claude API accepted the key (no tokens used).' };
    },
  };
}

/** Run the tester for a service id ("alpaca", "crypto:kraken"...): always resolves, never with a secret inside. */
export async function testService(id, testers, { demo = config.demo } = {}) {
  if (demo) return { ok: true, detail: 'Demo mode: no real connection was made.' };
  const [kind, sub] = String(id).split(':');
  const venue = getVenue(kind);
  const fn = testers[kind] || (venue?.test ? () => venue.test() : null);
  if (!fn) return { ok: false, detail: 'There is nothing to test for this service.' };
  try {
    const r = await withTimeout(Promise.resolve(fn(sub)));
    return { ok: !!r.ok, detail: redact(r.detail) };
  } catch (err) {
    const raw = redact(err?.message || String(err));
    return { ok: false, detail: redact(explainError(raw)), raw: raw.slice(0, 300) };
  }
}
