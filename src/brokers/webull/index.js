import crypto from 'crypto';
import { registerVenue } from '../registry.js';
import { addService } from '../../secrets/catalog.js';
import { saveValue } from '../../secrets/index.js';
import { registerSecret } from '../../secrets/redact.js';
import { RateGate, TtlCache, cleanBars, fetchWithTimeout, toNum, toText, sleep, wholeShares } from '../util.js';
import { zonedParts, zonedToUtc } from '../../utils/tz.js';

/**
 * Webull OpenAPI (HTTP, signed requests). Plan and sources: docs/brokers-plan.md section 7.
 *
 * Ids: webull:SYMBOL (US stocks and ETFs, in dollars). Whole shares only, so the stop order at Webull
 * always covers the position.
 *
 * Test mode is Webull's sandbox (api.sandbox.webull.com, its own app key, 15-minute delayed data);
 * real money uses the production app (api.webull.com, or WEBULL_HOST). Every request is signed with
 * HMAC-SHA256 as on https://developer.webull.com/apis/docs/authentication/signature; the app secret is
 * never sent. With 2FA on, an access token is created here and approved in the Webull app.
 *
 * Market hours: Webull's calendar endpoint belongs to the broker API, so the regular US session
 * (9:30-16:00 New York, Monday to Friday) is used; exchange holidays are not known to the bot.
 */
const env = (k, d = '') => (process.env[k] || '').trim() || d;

export const HOSTS = { test: 'api.sandbox.webull.com', live: 'api.webull.com' };
const KEYS = {
  test: { key: 'WEBULL_APP_KEY', secret: 'WEBULL_APP_SECRET', token: 'WEBULL_ACCESS_TOKEN', account: 'WEBULL_ACCOUNT_ID' },
  live: { key: 'WEBULL_LIVE_APP_KEY', secret: 'WEBULL_LIVE_APP_SECRET', token: 'WEBULL_LIVE_ACCESS_TOKEN', account: 'WEBULL_LIVE_ACCOUNT_ID' },
};
const HOST_RX = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.webull[a-z]*\.[a-z]{2,6}$/;

export function hostFor(e) {
  if (e === 'test') return HOSTS.test;
  const h = env('WEBULL_HOST', HOSTS.live).toLowerCase();
  if (!HOST_RX.test(h)) throw new Error('WEBULL_HOST must be a Webull API host name such as api.webull.com');
  return h;
}

const TIMESPANS = { '1m': 'M1', '5m': 'M5', '15m': 'M15', '30m': 'M30', '1h': 'M60', '4h': 'M240', '1d': 'D' };
const REFRESH_MS = 60_000;

/** Python's urllib.parse.quote(s, safe=''): everything but letters, digits and _.-~ is encoded. */
const quote = (s) => encodeURIComponent(s).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * The documented signature: sorted query + signing headers + host as name=value&..., then
 * path & that [& UPPER(SHA256(body))], URL-encoded, HMAC-SHA256 with key `secret&`, base64.
 */
export function signRequest({ path, query = {}, bodyString = '', appKey, appSecret, host, timestamp, nonce }) {
  const all = { ...query, 'x-app-key': appKey, 'x-timestamp': timestamp, 'x-signature-algorithm': 'HMAC-SHA256', 'x-signature-version': '1.0', 'x-signature-nonce': nonce, host };
  const str1 = Object.keys(all).sort().map(k => `${k}=${all[k]}`).join('&');
  const str3 = bodyString ? `${path}&${str1}&${crypto.createHash('sha256').update(bodyString, 'utf8').digest('hex').toUpperCase()}` : `${path}&${str1}`;
  return crypto.createHmac('sha256', `${appSecret}&`).update(quote(str3), 'utf8').digest('base64');
}

/** webull ids: a US ticker. */
export function parseWebull(rest) {
  const s = String(rest).trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9.]{0,9}$/.test(s)) throw new Error('Webull ids look like webull:AAPL (US stocks and ETFs only)');
  return { symbol: s, exchange: null, currency: 'USD', key: s, wholeShares: true };
}

/** Bar times like "2021-12-28T09:00:09.945+0000". */
const parseTime = (t) => (typeof t === 'string' ? Date.parse(t.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : NaN);

export function toWebullCandles(rows = []) {
  return cleanBars((Array.isArray(rows) ? rows : []).map(b => ({
    timestamp: parseTime(b?.time), open: toNum(b?.open), high: toNum(b?.high), low: toNum(b?.low), close: toNum(b?.close), volume: Math.max(0, toNum(b?.volume) ?? 0),
  })));
}

/** Regular US session: 9:30-16:00 New York, Monday to Friday (no holiday calendar). */
export function usSession(now = Date.now()) {
  const tz = 'America/New_York';
  const p = zonedParts(now, tz);
  const open = (y, m, d) => zonedToUtc(y, m, d, 9, 30, tz);
  const close = (y, m, d) => zonedToUtc(y, m, d, 16, 0, tz);
  for (let i = 0; i < 8; i++) {
    const day = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
    const [y, m, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
    const wd = day.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    if (i === 0 && now >= open(y, m, d) && now < close(y, m, d)) return { isOpen: true, nextOpen: null };
    if (open(y, m, d) > now) return { isOpen: false, nextOpen: open(y, m, d) };
  }
  return { isOpen: false, nextOpen: null };
}

function webullError(status, body) {
  const code = toText(body?.error_code, 60);
  const msg = toText(body?.message, 200);
  if (status === 429) return 'Webull rate limit reached: slowing down';
  if (status === 401) return `Webull refused the key or the signature (HTTP 401${code ? `, ${code}` : ''}): check the app key and secret${msg ? ` (${msg})` : ''}`;
  if (status === 403) return `Webull refused the request (HTTP 403${code ? `, ${code}` : ''})${msg ? `: ${msg}` : ''}`;
  return `Webull HTTP ${status}${code ? ` ${code}` : ''}${msg ? `: ${msg}` : ''}`;
}

// ---------------------------------------------------------------- HTTP client (one per environment)

export class WebullClient {
  constructor({ env: e, fetchFn = (...a) => fetch(...a), now = () => Date.now(), wait = sleep, nonce = () => crypto.randomBytes(16).toString('hex') }) {
    Object.assign(this, { env: e, fetchFn, now, wait, nonce });
    this.gates = new Map(); // one per endpoint: Webull counts each endpoint separately
  }

  keys() {
    const k = KEYS[this.env];
    return { key: env(k.key), secret: env(k.secret), token: env(k.token), names: [k.key, k.secret] };
  }

  gate(path) {
    if (!this.gates.has(path)) {
      // sandbox 30 per 60 s on every endpoint; production balances, positions and order reads 2 per 2 s, account list 10 per 30 s
      const ms = this.env === 'test' ? 2_050 : path === '/trading/accounts/list' ? 3_050 : 1_050;
      this.gates.set(path, new RateGate({ minMs: ms, now: this.now, wait: this.wait }));
    }
    return this.gates.get(path);
  }

  async request(method, path, { query = {}, body = null, retry = true } = {}) {
    const { key, secret, token, names } = this.keys();
    if (!key || !secret) throw new Error(`Add ${names.join(' and ')} in the Configuration section of the Settings tab first`);
    registerSecret(secret);
    const host = hostFor(this.env);
    const gate = this.gate(path);
    return gate.run(async () => {
      const bodyString = body ? JSON.stringify(body) : '';
      const timestamp = new Date(this.now()).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const nonce = this.nonce();
      const q = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]));
      const headers = {
        'x-app-key': key,
        'x-timestamp': timestamp,
        'x-signature': signRequest({ path, query: q, bodyString, appKey: key, appSecret: secret, host, timestamp, nonce }),
        'x-signature-algorithm': 'HMAC-SHA256',
        'x-signature-version': '1.0',
        'x-signature-nonce': nonce,
        'x-version': 'v3',
        Accept: 'application/json',
        ...(token ? { 'x-access-token': token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      };
      const qs = Object.keys(q).length ? `?${new URLSearchParams(q)}` : '';
      const res = await fetchWithTimeout(this.fetchFn, `https://${host}${path}${qs}`, { method, headers, ...(body ? { body: bodyString } : {}) });
      const text = await res.text().catch(() => '');
      let parsed = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
      if (res.ok) return parsed;
      if (res.status === 429) gate.pause(10_000);
      const err = new Error(webullError(res.status, parsed));
      err.status = res.status;
      throw err;
    }).catch((err) => {
      if (retry && err.status === 429 && method === 'GET') return this.request(method, path, { query, body, retry: false });
      throw err;
    });
  }

  get(path, query) { return this.request('GET', path, { query }); }
  post(path, body) { return this.request('POST', path, { body }); }
}

// ---------------------------------------------------------------- the venue (market data)

export class WebullVenue {
  constructor({ fetchFn = (...a) => fetch(...a), now = () => Date.now(), wait = sleep, nonce } = {}) {
    this.id = 'webull';
    this.name = 'Webull';
    this.type = 'stock';
    this.syntax = 'webull:AAPL';
    this.note = 'US stocks and ETFs in dollars, whole shares. Test mode uses Webull\'s sandbox with prices 15 minutes late. With a euro account, the dollar rate comes from IBKR or Saxo.';
    this.warning = 'Webull: the bot was built from Webull\'s US documentation. Webull\'s European service was not verified. Start in test mode, and with real money start with the smallest amount.';
    this.confirmText = 'WEBULL REAL MONEY';
    this.presets = ['AAPL', 'MSFT', 'SPY', 'NVDA'];
    this.demo = {
      currency: 'USD',
      search: [
        { spec: 'webull:AAPL', symbol: 'AAPL', exchange: 'NASDAQ', currency: 'USD', name: 'Apple Inc (demo)' },
        { spec: 'webull:SPY', symbol: 'SPY', exchange: 'NYSE ARCA', currency: 'USD', name: 'SPDR S&P 500 ETF (demo)' },
      ],
    };
    Object.assign(this, { fetchFn, now, wait, nonce });
    this.clients = {};
    this.instruments = new TtlCache(12 * 3_600_000, now);
    this.bars = new Map();
  }

  client(e) {
    return (this.clients[e] ||= new WebullClient({ env: e, fetchFn: this.fetchFn, now: this.now, wait: this.wait, ...(this.nonce ? { nonce: this.nonce } : {}) }));
  }

  /** Prices from the test app when it has keys (delayed), otherwise the production app. */
  dataClient() {
    if (env(KEYS.test.key) && env(KEYS.test.secret)) return this.client('test');
    if (env(KEYS.live.key) && env(KEYS.live.secret)) return this.client('live');
    throw new Error('Add the Webull test app key and secret in the Configuration section of the Settings tab first');
  }

  parse(rest) { return parseWebull(rest); }

  async resolve(assetOrKey, client = null) {
    const p = parseWebull(typeof assetOrKey === 'string' ? assetOrKey : assetOrKey.id.slice(assetOrKey.venue.length + 1));
    return this.instruments.wrap(p.key, async () => {
      const body = await (client || this.dataClient()).get('/trading/instruments/stocks/profiles/list', { category: 'US_STOCK', symbols: p.symbol });
      const hit = (Array.isArray(body?.data) ? body.data : []).find(x => String(x?.symbol).toUpperCase() === p.symbol);
      if (!hit) throw new Error(`Webull does not know ${p.symbol}`);
      return {
        symbol: p.symbol,
        name: toText(hit.name, 80),
        exchange: toText(hit.exchange_code, 20),
        status: toText(hit.status, 4),
        category: hit.sub_category === 'ETF' ? 'US_ETF' : 'US_STOCK',
        currency: /^[A-Z]{3}$/.test(hit.currency || '') ? hit.currency : 'USD',
      };
    });
  }

  async instrument(asset) {
    const d = await this.resolve(asset);
    return { currency: d.currency, name: d.name, exchange: d.exchange };
  }

  async candles(asset, tf, { limit = 150 } = {}) {
    const timespan = TIMESPANS[tf];
    if (!timespan) throw new Error(`Webull candle sizes: ${Object.keys(TIMESPANS).join(', ')}`);
    const key = `${asset.id}|${tf}`;
    const want = Math.min(1200, Math.max(1, limit));
    const hit = this.bars.get(key);
    if (hit && this.now() - hit.at < REFRESH_MS && hit.asked >= want) return hit.candles.slice(-limit);
    const d = await this.resolve(asset);
    const body = await this.dataClient().post('/market-data/stocks/bars/list', { symbols: [d.symbol], category: d.category, timespan, count: want, real_time_required: true, trading_sessions: 'RTH' });
    const row = (Array.isArray(body?.result) ? body.result : []).find(r => String(r?.symbol).toUpperCase() === d.symbol);
    const candles = toWebullCandles(row?.result);
    this.bars.set(key, { at: this.now(), candles, asked: want });
    return candles.slice(-limit);
  }

  /** The sandbox is 15 minutes late (Webull's docs). The bot does not read Webull's bid and ask yet, so no spread is known. */
  priceSource() {
    return env(KEYS.test.key) && env(KEYS.test.secret)
      ? { kind: 'delayed', text: 'US prices from Webull\'s test service, 15 minutes late', note: 'The real-money app keys give real-time prices, if your Webull account has the market data.' }
      : { kind: 'official', text: 'US prices through Webull, real time', note: 'As far as your Webull market data covers.' };
  }

  async clock() { return usSession(this.now()); }

  /** Webull looks up exact tickers (no name search): "AAPL" or "AAPL, MSFT". */
  async search(text) {
    const symbols = [...new Set(String(text).toUpperCase().split(/[\s,]+/).filter(s => /^[A-Z][A-Z0-9.]{0,9}$/.test(s)))].slice(0, 10);
    if (!symbols.length) return [];
    const body = await this.dataClient().get('/trading/instruments/stocks/profiles/list', { category: 'US_STOCK', symbols: symbols.join(',') });
    return (Array.isArray(body?.data) ? body.data : [])
      .filter(x => typeof x?.symbol === 'string' && x.status !== 'NT')
      .map(x => {
        const symbol = toText(x.symbol, 10).toUpperCase();
        return { spec: `webull:${symbol}`, symbol, exchange: toText(x.exchange_code, 20), currency: 'USD', name: toText(x.name, 80) };
      })
      .filter(r => { try { parseWebull(r.symbol); return true; } catch { return false; } });
  }

  /** Paper fees: commission as a setting (default 0); US sell fees (SEC, TAF) are added for dollar stocks by assets.js. */
  fees() {
    const n = env('WEBULL_COMMISSION_PER_ORDER') ? Number(env('WEBULL_COMMISSION_PER_ORDER')) : 0;
    return { pct: 0, commission: { min: Number.isFinite(n) && n >= 0 && n < 100 ? n : 0 }, fxPct: 0, source: env('WEBULL_COMMISSION_PER_ORDER') ? 'config' : 'estimate' };
  }

  liveKeys(sandbox) {
    const k = KEYS[sandbox ? 'test' : 'live'];
    const missing = [k.key, k.secret, ...(sandbox ? [] : [k.account])].filter(n => !env(n));
    return { ok: !missing.length, missing, names: { key: k.key } };
  }

  liveBroker({ sandbox }) { return new WebullBroker({ venue: this, sandbox }); }

  /** Extra buttons on the Configuration card. */
  get actions() {
    return [
      { id: 'token-test', label: 'Create 2FA token (test)', run: () => this.createToken('test') },
      { id: 'token-live', label: 'Create 2FA token (real money)', run: () => this.createToken('live') },
    ];
  }

  /** 2FA (https://developer.webull.com/apis/docs/authentication/token): create, then approve in the Webull app within 5 minutes. */
  async createToken(e) {
    const body = await this.client(e).post('/auth/tokens/create', null);
    const token = typeof body?.token === 'string' && /^[A-Za-z0-9]{16,128}$/.test(body.token) ? body.token : null;
    if (!token) throw new Error('Webull sent no token');
    registerSecret(token);
    saveValue(KEYS[e].token, token);
    const status = toText(body.status, 12);
    return { ok: true, detail: status === 'NORMAL' ? 'Token created and active.' : 'Token created and saved. Approve it in the Webull app within 5 minutes (Menu, Messages, OpenAPI Notifications), then use Test connection.' };
  }

  /** Configuration section (Settings tab): the account list and, with 2FA, the token status (read-only). */
  async test() {
    const parts = [];
    let ok = false;
    for (const e of ['test', 'live']) {
      const c = this.client(e);
      const { key, secret, token } = c.keys();
      if (!key || !secret) continue;
      const label = e === 'test' ? 'Test (sandbox)' : 'Real money';
      let tokenText = '';
      if (token) {
        const st = await c.post('/auth/tokens/check', { token });
        tokenText = ` 2FA token: ${toText(st?.status, 12).toLowerCase() || 'unknown'}.`;
      }
      const list = await c.get('/trading/accounts/list');
      const n = Array.isArray(list) ? list.length : 0;
      parts.push(`${label}: ${n} account${n === 1 ? '' : 's'}.${tokenText}`);
      ok = ok || n > 0;
    }
    if (!parts.length) return { ok: false, detail: 'Add the test app key and secret first.' };
    return { ok, detail: parts.join(' ') };
  }
}

// ---------------------------------------------------------------- real orders (LiveDesk)

const OPEN = new Set(['PENDING', 'SUBMITTED', 'PARTIAL_FILLED']);

export class WebullBroker {
  constructor({ venue, sandbox = false, wait = sleep, fillWaitMs = 30_000 }) {
    this.venue = venue;
    this.sandbox = sandbox;
    this.env = sandbox ? 'test' : 'live';
    this.api = venue.client(this.env);
    this.wait = wait;
    this.fillWaitMs = fillWaitMs;
    this.account = null;
  }

  async check() {
    if (this.account) return true;
    const want = env(KEYS[this.env].account);
    if (!this.sandbox && !want) throw new Error('Add WEBULL_LIVE_ACCOUNT_ID in the Configuration section of the Settings tab before real money');
    const list = (await this.api.get('/trading/accounts/list')) || [];
    const usable = (Array.isArray(list) ? list : []).filter(a => typeof a?.account_id === 'string' && /^(INDIVIDUAL_CASH|INDIVIDUAL_MARGIN)$/.test(a.account_class || 'INDIVIDUAL_CASH'));
    const a = want ? usable.find(x => x.account_id === want) : usable[0];
    if (!a) throw new Error(want ? 'The Webull app does not have the configured stock account id' : 'Webull sent no stock account');
    this.account = a.account_id;
    return true;
  }

  #details(market) { return this.venue.resolve(market, this.api); }

  async freeCash() {
    await this.check();
    const b = await this.api.get('/trading/assets/balances/get', { account_id: this.account });
    const usd = (Array.isArray(b?.account_currency_assets) ? b.account_currency_assets : []).find(x => x?.currency === 'USD') || {};
    const cash = toNum(usd.cash_balance) ?? toNum(b?.total_cash_balance) ?? 0;
    const power = toNum(usd.buying_power) ?? cash;
    const free = Math.min(cash, power); // long only, no margin
    if (!(free > 0)) throw new Error('No dollar cash in the Webull account');
    return free;
  }

  async minCost(market, price) { return price; }
  quoteOf() { return 'USD'; }
  async marketOpen() { return usSession(Date.now()).isOpen; }

  async #place(market, order) {
    const d = await this.#details(market);
    if (order.side === 'BUY' && d.status !== 'OC') throw new Error(`Webull does not allow buying ${d.symbol} now (status ${d.status || 'unknown'})`);
    const id = crypto.randomBytes(16).toString('hex'); // 32 characters, the documented maximum
    const r = await this.api.post('/trading/orders/place', {
      account_id: this.account,
      new_orders: [{ client_order_id: id, combo_type: 'NORMAL', symbol: d.symbol, instrument_type: 'EQUITY', market: 'US', entrust_type: 'QTY', support_trading_session: 'CORE', ...order }],
    });
    if (r?.client_order_id && r.client_order_id !== id) throw new Error('Webull answered for another order');
    return id;
  }

  async #filled(market, orderId) {
    const until = Date.now() + this.fillWaitMs;
    for (;;) {
      const st = await this.order(market, orderId);
      if (st.status === 'filled') return st;
      if (st.status === 'canceled') throw new Error('Webull cancelled or refused the order');
      if (Date.now() > until) {
        await this.cancel(market, orderId).catch(() => {});
        throw new Error('the order did not fill in time and was cancelled');
      }
      await this.wait(2000);
    }
  }

  async buy(market, cost, refPrice) {
    await this.check();
    const qty = wholeShares(cost, refPrice * 1.01);
    if (qty < 1) throw new Error(`one share (about ${refPrice.toFixed(2)}) costs more than the ${cost.toFixed(2)} allowed`);
    const orderId = await this.#place(market, { side: 'BUY', order_type: 'MARKET', quantity: String(qty), time_in_force: 'DAY' });
    const f = await this.#filled(market, orderId);
    return { orderId, qty: f.qty, price: f.price, fee: f.fee };
  }

  async sell(market, qty) {
    await this.check();
    const n = Math.floor(qty + 1e-9);
    if (n < 1) throw new Error('nothing to sell');
    const orderId = await this.#place(market, { side: 'SELL', order_type: 'MARKET', quantity: String(n), time_in_force: 'DAY' });
    const f = await this.#filled(market, orderId);
    return { orderId, qty: f.qty, price: f.price, fee: f.fee };
  }

  /** Stop kept at Webull: STOP_LOSS, good till cancelled, regular hours. US ticks: 0.01, 0.0001 under one dollar. */
  async placeStop(market, qty, stop) {
    await this.check();
    const tick = stop >= 1 ? 0.01 : 0.0001;
    const price = (Math.floor(stop / tick + 1e-9) * tick).toFixed(stop >= 1 ? 2 : 4);
    const orderId = await this.#place(market, { side: 'SELL', order_type: 'STOP_LOSS', stop_price: price, quantity: String(Math.floor(qty + 1e-9)), time_in_force: 'GTC' });
    return { orderId, expires: false };
  }

  async cancel(market, orderId) {
    await this.check();
    if (!/^[a-f0-9]{32}$/.test(String(orderId))) throw new Error('bad order id');
    await this.api.post('/trading/orders/cancel', { account_id: this.account, client_order_id: orderId });
    for (let i = 0; i < 10; i++) {
      if ((await this.order(market, orderId)).status !== 'open') return;
      await this.wait(2000);
    }
    throw new Error('Webull did not confirm the cancel in time');
  }

  async order(market, orderId) {
    await this.check();
    const r = await this.api.get('/trading/orders/get', { account_id: this.account, client_order_id: orderId });
    const o = (Array.isArray(r?.orders) ? r.orders : []).find(x => !x?.client_order_id || x.client_order_id === orderId);
    if (!o) return { status: 'open', price: null, qty: null, fee: 0 };
    const filled = toNum(o.filled_quantity) ?? 0;
    const price = toNum(o.filled_price);
    const commission = toNum(o.commission?.actual_commission) ?? 0;
    const fees = (Array.isArray(o.fees) ? o.fees : []).reduce((s, f) => s + (toNum(f?.actual_value) ?? 0), 0);
    const fee = Math.max(0, commission + fees);
    if (o.status === 'FILLED') return { status: 'filled', price, qty: filled, fee: fee < 1e6 ? fee : 0 };
    if (OPEN.has(o.status)) return { status: 'open', price: null, qty: toNum(o.total_quantity), fee: 0 };
    return filled > 0 ? { status: 'filled', price, qty: filled, fee } : { status: 'canceled', price: null, qty: 0, fee: 0 };
  }

  async held(market) {
    await this.check();
    const d = await this.#details(market);
    const list = (await this.api.get('/trading/assets/positions/list', { account_id: this.account })) || [];
    return Math.max(0, (Array.isArray(list) ? list : []).filter(p => p?.instrument_type === 'EQUITY' && String(p.symbol).toUpperCase() === d.symbol).reduce((s, p) => s + (toNum(p.quantity) || 0), 0));
  }

  async openOrders() {
    await this.check();
    const r = await this.api.get('/trading/orders/open-orders/list', { account_id: this.account });
    return (Array.isArray(r?.data) ? r.data : []).flatMap(g => (Array.isArray(g?.orders) ? g.orders : []))
      .map(o => ({ orderId: toText(o.client_order_id, 40), symbol: toText(o.symbol, 12), side: o.side === 'BUY' ? 'buy' : 'sell', qty: toNum(o.total_quantity), type: toText(o.order_type, 20), stop: toNum(o.stop_price) }));
  }

  async positions() {
    await this.check();
    const list = (await this.api.get('/trading/assets/positions/list', { account_id: this.account })) || [];
    return (Array.isArray(list) ? list : []).filter(p => p?.instrument_type === 'EQUITY')
      .map(p => ({ symbol: toText(p.symbol, 12), qty: toNum(p.quantity), avgPrice: toNum(p.cost_price), currency: 'USD' }));
  }

  async cash() {
    await this.check();
    const b = await this.api.get('/trading/assets/balances/get', { account_id: this.account });
    return { currency: 'USD', available: toNum(b?.total_cash_balance), total: toNum(b?.total_net_liquidation_value) };
  }
}

// ---------------------------------------------------------------- registration

export const webull = registerVenue(new WebullVenue());

addService({
  id: 'webull',
  platform: 'webull',
  name: 'Webull',
  about: 'US stocks through the Webull OpenAPI with signed requests (the secret never leaves this computer). The test app (sandbox) is approved automatically; real money needs a separate production app.',
  warning: webull.warning,
  test: true,
  actions: () => webull.actions.map(({ id, label }) => ({ id, label })),
  runAction: (id) => webull.actions.find(a => a.id === id)?.run(),
  fields: [
    { env: 'WEBULL_APP_KEY', label: 'Test app key', hint: 'From the sandbox (PaperTrade) application in the Webull developer portal.', link: 'https://developer.webull.com/apis/docs/authentication/IndividualApplicationAPI', required: true, secret: true, apply: 'now' },
    { env: 'WEBULL_APP_SECRET', label: 'Test app secret', hint: 'Used only to sign requests on this computer.', link: 'https://developer.webull.com/apis/docs/authentication/signature', required: true, secret: true, apply: 'now' },
    { env: 'WEBULL_ACCOUNT_ID', label: 'Test account ID', hint: 'Optional: the first stock account of the sandbox is used.', link: 'https://developer.webull.com/apis/docs/reference/account-list', secret: false, apply: 'now' },
    { env: 'WEBULL_ACCESS_TOKEN', label: 'Test 2FA token', hint: 'Only with two-factor authentication on: use "Create 2FA token (test)" below.', link: 'https://developer.webull.com/apis/docs/authentication/token', secret: true, apply: 'now' },
    { env: 'WEBULL_COMMISSION_PER_ORDER', kind: 'decimal', label: 'Paper commission per order', hint: 'Optional, in dollars. Default 0 (an estimate); US sell fees are added for dollar stocks.', secret: false, apply: 'restart' },
    { env: 'WEBULL_LIVE_APP_KEY', label: 'Real-money app key', hint: 'Needed for real money only: the production application.', link: 'https://developer.webull.com/apis/docs/authentication/IndividualApplicationAPI', secret: true, apply: 'now' },
    { env: 'WEBULL_LIVE_APP_SECRET', label: 'Real-money app secret', hint: 'The secret of the production application.', link: 'https://developer.webull.com/apis/docs/authentication/signature', secret: true, apply: 'now' },
    { env: 'WEBULL_LIVE_ACCOUNT_ID', label: 'Real-money account ID', hint: 'Needed for real orders. The bot refuses to trade without it.', link: 'https://developer.webull.com/apis/docs/reference/account-list', secret: true, apply: 'now' },
    { env: 'WEBULL_LIVE_ACCESS_TOKEN', label: 'Real-money 2FA token', hint: 'Only with two-factor authentication on: use "Create 2FA token (real money)" and approve it in the Webull app within 5 minutes.', link: 'https://developer.webull.com/apis/docs/authentication/token', secret: true, apply: 'now' },
    { env: 'WEBULL_HOST', label: 'Production API host', hint: 'Optional: api.webull.com. Only change it if Webull gave you another host.', link: 'https://developer.webull.com/apis/docs/sdk', secret: false, apply: 'now' },
  ],
});
