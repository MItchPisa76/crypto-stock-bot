/**
 * What the Configuration section of the Settings tab can manage: one entry per service, one field per setting (its .env name).
 *
 * secret:   true -> write-only; the server only ever says "saved" plus the last 4 characters
 * required: needed for the service to work at all (optional fields are marked as such)
 * apply:    'live' -> takes effect right away; 'restart' -> the bot must be restarted
 * kind:     'text' (default) | 'choice' (with `choices`) | 'number'
 * platform: the venue id when the service can trade (it gets the paper / real money switch)
 *
 * LIVE_TRADING is deliberately not here: real money stays a separate, deliberate .env change.
 * Broker commits add their own services (ibkr, saxo, webull).
 */
export const CRYPTO_EXCHANGES = ['binance', 'bybit', 'okx', 'kraken', 'coinbase', 'kucoin', 'bitget', 'gate'];
const EXCHANGE_NAMES = { binance: 'Binance', bybit: 'Bybit', okx: 'OKX', kraken: 'Kraken', coinbase: 'Coinbase', kucoin: 'KuCoin', bitget: 'Bitget', gate: 'Gate' };
const KEY_PAGES = {
  binance: 'https://www.binance.com/en/my/settings/api-management',
  bybit: 'https://www.bybit.com/app/user/api-management',
  okx: 'https://www.okx.com/account/my-api',
  kraken: 'https://www.kraken.com/u/security/api',
  coinbase: 'https://www.coinbase.com/settings/api',
  kucoin: 'https://www.kucoin.com/account/api',
  bitget: 'https://www.bitget.com/account/newapi',
  gate: 'https://www.gate.io/myaccount/apikeys',
};
const PASSPHRASE = ['okx', 'kucoin', 'bitget'];

function cryptoService(venue) {
  const V = venue.toUpperCase();
  const name = EXCHANGE_NAMES[venue];
  const link = KEY_PAGES[venue];
  const dataKeys = venue === 'binance'
    ? [
      { env: 'BINANCE_API_KEY', label: 'Testnet / data API key', hint: 'Optional: prices are public and always the real market\'s. Only Test connection uses it.', link: 'https://testnet.binance.vision/', secret: true, apply: 'restart' },
      { env: 'BINANCE_SECRET', label: 'Testnet / data secret', hint: 'Shown once when you create the key.', link: 'https://testnet.binance.vision/', secret: true, apply: 'restart' },
    ]
    : [
      { env: `${V}_API_KEY`, label: 'Data API key', hint: 'Optional: prices are public, so paper trading needs no key.', link, secret: true, apply: 'restart' },
      { env: `${V}_SECRET`, label: 'Data secret', hint: 'Shown once when you create the key.', link, secret: true, apply: 'restart' },
    ];
  return {
    id: `crypto:${venue}`,
    group: 'crypto',
    platform: venue,
    name,
    about: `${name} keys. Real-money keys are used only with LIVE_TRADING=true in .env and the asset switched on.`,
    test: true,
    fields: [
      ...dataKeys,
      { env: `LIVE_${V}_API_KEY`, label: 'Real-money API key', hint: 'Create it with trading on and withdrawals off.', link, secret: true, apply: 'restart' },
      { env: `LIVE_${V}_SECRET`, label: 'Real-money secret', hint: 'Shown once when you create the key.', link, secret: true, apply: 'restart' },
      ...(PASSPHRASE.includes(venue) ? [{ env: `LIVE_${V}_PASSWORD`, label: 'Real-money passphrase', hint: `The passphrase you chose when creating the ${name} key.`, link, secret: true, apply: 'restart' }] : []),
    ],
  };
}

export const SERVICES = [
  {
    id: 'alpaca',
    platform: 'alpaca',
    name: 'Alpaca (US stocks)',
    about: 'Stock prices and the market clock. A free paper account is enough.',
    test: true,
    fields: [
      { env: 'ALPACA_API_KEY', label: 'Paper API key ID', required: true, hint: 'Alpaca dashboard, paper account, "API keys", Generate.', link: 'https://app.alpaca.markets/paper/dashboard/overview', secret: true, apply: 'live' },
      { env: 'ALPACA_SECRET_KEY', label: 'Paper secret key', required: true, hint: 'Shown once next to the key ID.', link: 'https://app.alpaca.markets/paper/dashboard/overview', secret: true, apply: 'live' },
      { env: 'ALPACA_FEED', label: 'Price feed', kind: 'choice', choices: ['iex', 'sip'], hint: 'iex is free; sip needs a paid Alpaca data plan.', link: 'https://docs.alpaca.markets/docs/about-market-data-api', secret: false, apply: 'restart' },
      { env: 'ALPACA_LIVE_API_KEY', label: 'Real-money API key ID', hint: 'Alpaca dashboard, live account, "API keys".', link: 'https://app.alpaca.markets/brokerage/dashboard/overview', secret: true, apply: 'restart' },
      { env: 'ALPACA_LIVE_SECRET_KEY', label: 'Real-money secret key', hint: 'Shown once next to the key ID.', link: 'https://app.alpaca.markets/brokerage/dashboard/overview', secret: true, apply: 'restart' },
    ],
  },
  {
    id: 'oanda',
    name: 'OANDA (forex)',
    about: 'Forex prices. A free practice account token works.',
    test: true,
    fields: [
      { env: 'OANDA_API_TOKEN', label: 'API token', required: true, hint: 'OANDA account, "Manage API access", Generate.', link: 'https://www.oanda.com/demo-account/tpa/personal_token', secret: true, apply: 'restart' },
      { env: 'OANDA_ENV', label: 'Account type', kind: 'choice', choices: ['practice', 'live'], hint: 'Practice unless the token is from a live account.', link: 'https://developer.oanda.com/rest-live-v20/introduction/', secret: false, apply: 'restart' },
    ],
  },
  ...CRYPTO_EXCHANGES.map(cryptoService),
  {
    id: 'email',
    name: 'Email alerts',
    about: 'Trade, approval and signal alerts by email. Gmail works with an app password.',
    test: true,
    fields: [
      { env: 'SMTP_USER', label: 'Email address (login)', required: true, hint: 'The account that sends the alerts.', link: 'https://myaccount.google.com/', secret: false, apply: 'live' },
      { env: 'SMTP_PASS', label: 'App password', required: true, hint: 'Google account, Security, 2-Step Verification, App passwords.', link: 'https://myaccount.google.com/apppasswords', secret: true, apply: 'live' },
      { env: 'EMAIL_TO', label: 'Send alerts to', hint: 'Optional: your own address is used when empty.', link: 'https://myaccount.google.com/', secret: false, apply: 'live' },
      { env: 'SMTP_HOST', label: 'Mail server', hint: 'Optional: smtp.gmail.com when empty.', link: 'https://support.google.com/a/answer/176600', secret: false, apply: 'live' },
      { env: 'SMTP_PORT', label: 'Mail server port', kind: 'number', hint: 'Optional: 465 when empty.', link: 'https://support.google.com/a/answer/176600', secret: false, apply: 'live' },
    ],
  },
  {
    id: 'telegram',
    name: 'Telegram alerts',
    about: 'Alerts and commands in Telegram. After saving, press Connect on the Connections tab.',
    test: true,
    fields: [
      { env: 'TELEGRAM_BOT_TOKEN', label: 'Bot token', required: true, hint: 'Message @BotFather in Telegram, send /newbot and copy the token.', link: 'https://core.telegram.org/bots/tutorial#obtain-your-bot-token', secret: true, apply: 'restart' },
      { env: 'TELEGRAM_CHAT_ID', label: 'Chat ID', hint: 'Optional: the Connect button finds it for you.', link: 'https://core.telegram.org/bots/api#chat', secret: false, apply: 'live' },
    ],
  },
  {
    id: 'anthropic',
    name: 'Claude (news scoring)',
    about: 'Optional: Claude scores news headlines. Without a key the free keyword rules are used.',
    test: true,
    fields: [
      { env: 'ANTHROPIC_API_KEY', label: 'API key', required: true, hint: 'Claude Console, API keys, Create key.', link: 'https://console.anthropic.com/settings/keys', secret: true, apply: 'live' },
    ],
  },
  {
    id: 'finnhub',
    name: 'Finnhub (earnings dates)',
    about: 'Optional: earnings dates for your US stocks, for the calendar rules. Without a key the earnings rule does nothing unless you add an event file.',
    test: false,
    fields: [
      { env: 'FINNHUB_API_KEY', label: 'API key', required: true, hint: 'finnhub.io, sign up, Dashboard, API key. Check there what your plan includes.', link: 'https://finnhub.io/dashboard', secret: true, apply: 'live' },
    ],
  },
  {
    id: 'dashboard',
    name: 'Dashboard password',
    about: 'Protects buttons that change things. Needed when the dashboard is reachable from other computers.',
    test: false,
    fields: [
      { env: 'DASHBOARD_TOKEN', label: 'Dashboard token', hint: 'Any long random text. This browser remembers it after saving.', link: 'https://github.com/MItchPisa76/crypto-stock-bot#security', secret: true, apply: 'live' },
    ],
  },
];

const extra = [];
/** Broker modules add their service here. */
export function addService(service) {
  if (!allServices().some(s => s.id === service.id)) extra.push(service);
}

export const allServices = () => [...SERVICES, ...extra];
export const serviceById = (id) => allServices().find(s => s.id === id) || null;
export const fieldByEnv = (env) => {
  for (const s of allServices()) {
    const f = s.fields.find(x => x.env === env);
    if (f) return { ...f, service: s.id };
  }
  return null;
};
export const secretEnvNames = () => allServices().flatMap(s => s.fields.filter(f => f.secret).map(f => f.env));
