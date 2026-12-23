import crypto from 'crypto';
import { registerVenue } from '../registry.js';
import { addService } from '../../secrets/catalog.js';
import { RateGate, TtlCache, cleanBars, fetchWithTimeout, toNum, toText, sleep, wholeShares } from '../util.js';
import { timeframeToMs } from '../../utils/time.js';
import { SaxoAuth, ENVS } from './auth.js';

/**
 * Saxo Bank OpenAPI (REST, polled). Plan and sources: docs/brokers-plan.md section 6.
 *
 * Ids: saxo:SYMBOL:exchange, the symbol as Saxo writes it ("AAPL:xnas" -> saxo:AAPL:xnas, SAP on Xetra -> saxo:SAP:xetr).
 * Use Search in the add dialog to find the exact code. Stocks only, whole shares (Amount is in shares).
 *
 * SIM is the paper account (separate app keys and login); real money uses the live app and login.
 * Prices come from the SIM login when there is one (otherwise the live login, read-only).
 *
 * Limits (https://www.developer.saxo/openapi/learn/rate-limiting): 120 requests a minute per service group,
 * one order a second, 429 when exceeded with X-RateLimit-*-Remaining / -Reset headers. Bars are cached
 * and refreshed at most every 30 s per asset; a 429 or a "0 remaining" header pauses that group.
 */
const env = (k, d = '') => (process.env[k] || '').trim() || d;
const num = (k, d) => { const n = env(k) ? Number(env(k)) : NaN; return Number.isFinite(n) && n >= 0 && n < 1 ? n : d; };
const pos = (k, d) => { const n = env(k) ? Number(env(k)) : NaN; return Number.isFinite(n) && n >= 0 && n < 10_000 ? n : d; };

/** Chart v3 Horizon is in minutes. */
const HORIZONS = { '1m': 1, '5m': 5, '15m': 15, '30m': 30, '1h': 60, '4h': 240, '1d': 1440 };
const REFRESH_MS = 30_000;

/** saxo ids: SYMBOL:mic. Throws a readable error otherwise. */
export function parseSaxo(rest) {
  const m = /^([A-Za-z0-9][A-Za-z0-9.\-_]{0,14}):([A-Za-z0-9_]{2,10})$/.exec(String(rest).trim());
  if (!m) throw new Error('Saxo ids look like saxo:AAPL:xnas or saxo:SAP:xetr (symbol:exchange, as Saxo writes it; use Search)');
  const symbol = m[1].toUpperCase();
  const exchange = m[2].toLowerCase();
  return { symbol, exchange, currency: null, key: `${symbol}:${exchange}`, wholeShares: true };
}

/** Bars from chart v3 (`Data[].Time/Open/High/Low/Close/Volume`; bid/ask fields when there are no trades). */
export function toSaxoCandles(data = []) {
  const mid = (a, b) => (toNum(a) > 0 && toNum(b) > 0 ? (toNum(a) + toNum(b)) / 2 : null);
  return cleanBars((Array.isArray(data) ? data : []).map(s => ({
    timestamp: Date.parse(typeof s?.Time === 'string' ? s.Time : ''),
    open: toNum(s?.Open) ?? mid(s?.OpenBid, s?.OpenAsk),
    high: toNum(s?.High) ?? mid(s?.HighBid, s?.HighAsk),
    low: toNum(s?.Low) ?? mid(s?.LowBid, s?.LowAsk),
    close: toNum(s?.Close) ?? mid(s?.CloseBid, s?.CloseAsk),
    volume: Math.max(0, toNum(s?.Volume) ?? 0),
  })));
}

/** Trading schedule -> { isOpen, nextOpen } from the "AutomatedTrading" sessions. */
export function scheduleToClock(body, now = Date.now()) {
  const sessions = (Array.isArray(body?.Sessions) ? body.Sessions : [])
    .filter(s => s?.State === 'AutomatedTrading')
    .map(s => [Date.parse(s.StartTime), Date.parse(s.EndTime)])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a);
  if (!sessions.length) return null;
  const isOpen = sessions.some(([a, b]) => now >= a && now < b);
  const next = sessions.map(([a]) => a).filter(a => a > now).sort((a, b) => a - b)[0] ?? null;
  return { isOpen, nextOpen: isOpen ? null : next };
}

/** Error text from a Saxo error body ({ ErrorCode, Message } / { ErrorInfo: { ... } }), short and printable. */
function saxoError(status, body) {
  const e = body?.ErrorInfo || body || {};
  const code = toText(e.ErrorCode, 60);
  const msg = toText(e.Message, 200);
  if (status === 429) return 'Saxo rate limit reached: slowing down';
  if (status === 401) return 'Saxo refused the login token';
  if (status === 403) return `Saxo refused the request (HTTP 403${code ? `, ${code}` : ''}): the app may lack trading permission`;
  if (status === 409) return 'Saxo refused a duplicate order';
  return `Saxo HTTP ${status}${code ? ` ${code}` : ''}${msg ? `: ${msg}` : ''}`;
}

// ---------------------------------------------------------------- HTTP client (one per environment)

export class SaxoClient {
  constructor({ env: e, auth, fetchFn = (...a) => fetch(...a), now = () => Date.now(), wait = sleep }) {
    this.env = e;
    this.auth = auth;
    this.fetchFn = fetchFn;
    this.now = now;
    this.gates = new Map(); // service group -> RateGate
    this.wait = wait;
  }

  gate(path) {
    const group = path.split('/')[1] || 'root'; // /ref/..., /chart/..., /trade/..., /port/...
    if (!this.gates.has(group)) this.gates.set(group, new RateGate({ minMs: group === 'trade' ? 1_050 : 500, now: this.now, wait: this.wait })); // 120/min, 1 order/s
    return this.gates.get(group);
  }

  /** GET/POST/DELETE a path under the gateway. Returns the parsed body (or null for 204). */
  async request(method, path, { query, body, headers = {}, retry = true } = {}) {
    const gate = this.gate(path);
    return gate.run(async () => {
      const token = await this.auth.accessToken(this.env);
      const qs = query ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]))}` : '';
      const res = await fetchWithTimeout(this.fetchFn, `${ENVS[this.env].gateway}${path}${qs}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      this.#limits(res, gate);
      const text = await res.text().catch(() => '');
      let parsed = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
      if (res.ok) return parsed;
      const err = new Error(saxoError(res.status, parsed));
      err.status = res.status;
      throw err;
    }).catch(async (err) => {
      if (retry && err.status === 401) { this.auth.expire(this.env); return this.request(method, path, { query, body, headers, retry: false }); }
      if (retry && err.status === 429 && method === 'GET') return this.request(method, path, { query, body, headers, retry: false });
      throw err;
    });
  }

  /** X-RateLimit-<dimension>-Remaining / -Reset (seconds), and 429. */
  #limits(res, gate) {
    const h = res.headers;
    if (!h?.forEach) return;
    let pauseMs = 0;
    const remaining = {}; const reset = {};
    h.forEach((v, k) => {
      const m = /^x-ratelimit-(.+)-(remaining|reset)$/i.exec(k);
      if (!m) return;
      (m[2].toLowerCase() === 'remaining' ? remaining : reset)[m[1].toLowerCase()] = Number(v);
    });
    for (const [dim, left] of Object.entries(remaining)) {
      if (left <= 0 && reset[dim] > 0) pauseMs = Math.max(pauseMs, Math.min(reset[dim], 120) * 1000);
    }
    if (res.status === 429) pauseMs = Math.max(pauseMs, 5_000);
    if (pauseMs) gate.pause(pauseMs);
  }

  get(path, query) { return this.request('GET', path, { query }); }
}

// ---------------------------------------------------------------- the venue (market data)

export class SaxoVenue {
  constructor({ auth = new SaxoAuth(), fetchFn = (...a) => fetch(...a), now = () => Date.now(), wait = sleep } = {}) {
    this.id = 'saxo';
    this.name = 'Saxo';
    this.type = 'stock';
    this.syntax = 'saxo:AAPL:xnas, saxo:SAP:xetr';
    this.note = 'Log in to Saxo in the Configuration section of the Settings tab first (SIM for paper). Whole shares only. Prices may be delayed (Saxo says by how much).';
    this.presets = ['AAPL:xnas', 'MSFT:xnas', 'SAP:xetr', 'ASML:xams', 'NOVO_B:xcse'];
    this.demo = {
      currency: 'USD',
      search: [
        { spec: 'saxo:SAP:xetr', symbol: 'SAP', exchange: 'xetr', currency: 'EUR', name: 'SAP SE (demo)' },
        { spec: 'saxo:AAPL:xnas', symbol: 'AAPL', exchange: 'xnas', currency: 'USD', name: 'Apple Inc. (demo)' },
      ],
    };
    this.auth = auth;
    this.fetchFn = fetchFn;
    this.now = now;
    this.wait = wait;
    this.clients = {};
    this.instruments = new TtlCache(12 * 3_600_000, now);
    this.schedules = new TtlCache(30 * 60_000, now);
    this.bars = new Map();
    this.fx = new TtlCache(10 * 60_000, now);
  }

  /** Login in the browser (routes.js: /api/oauth/saxo/...). */
  get oauth() {
    return {
      envs: ['sim', 'live'],
      label: (e) => `Saxo ${ENVS[e]?.label || e}`,
      login: (e) => this.auth.loginUrl(e),
      callback: async (q) => { const e = await this.auth.callback(q); this.instruments.map.clear(); return e; },
      logout: (e) => this.auth.logout(e),
    };
  }

  /** For the Configuration section of the Settings tab: the redirect address to register and who is logged in (never a token). */
  oauthView() { return { redirectUri: this.auth.redirectUri(), logins: this.auth.status() }; }

  client(e) {
    return (this.clients[e] ||= new SaxoClient({ env: e, auth: this.auth, fetchFn: this.fetchFn, now: this.now, wait: this.wait }));
  }

  /** Market data: the SIM login, otherwise the live login (read-only calls). */
  dataClient() {
    const st = this.auth.status();
    if (st.sim.loggedIn) return this.client('sim');
    if (st.live.loggedIn) return this.client('live');
    throw new Error('Not logged in to Saxo: use "Log in to SIM" in the Configuration section of the Settings tab');
  }

  parse(rest) { return parseSaxo(rest); }

  /** Uic, currency, tick size... for an asset or a "SYMBOL:mic" key (cached). */
  async resolve(assetOrKey, client = null) {
    const p = parseSaxo(typeof assetOrKey === 'string' ? assetOrKey : assetOrKey.id.slice(assetOrKey.venue.length + 1));
    return this.instruments.wrap(p.key, async () => {
      const c = client || this.dataClient();
      const body = await c.get('/ref/v1/instruments', { Keywords: p.symbol, AssetTypes: 'Stock', $top: 50 });
      const hit = (Array.isArray(body?.Data) ? body.Data : []).find(x => String(x?.Symbol || '').toLowerCase() === p.key.toLowerCase() && x?.AssetType === 'Stock');
      const uic = toNum(hit?.Identifier);
      if (!hit || !Number.isInteger(uic)) throw new Error(`Saxo does not know ${p.key}: use Search to find the exact symbol`);
      const currency = toText(hit.CurrencyCode, 3);
      if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`Saxo sent no currency for ${p.key}`);
      let tick = null;
      try {
        const d = await c.get(`/ref/v1/instruments/details/${uic}/Stock`);
        tick = toNum(d?.TickSize);
      } catch { /* the tick size only rounds stop prices */ }
      return { uic, currency, name: toText(hit.Description, 80), exchangeId: toText(hit.ExchangeId, 20), tick: tick > 0 ? tick : null, key: p.key };
    });
  }

  async instrument(asset) {
    const d = await this.resolve(asset);
    return { currency: d.currency, name: d.name, exchange: d.exchangeId, uic: d.uic };
  }

  async candles(asset, tf, { limit = 150 } = {}) {
    const horizon = HORIZONS[tf];
    if (!horizon) throw new Error(`Saxo candle sizes: ${Object.keys(HORIZONS).join(', ')}`);
    const key = `${asset.id}|${tf}`;
    const hit = this.bars.get(key);
    const want = Math.min(1200, Math.max(1, limit));
    if (hit && this.now() - hit.at < REFRESH_MS && hit.asked >= want) return hit.candles.slice(-limit);
    const d = await this.resolve(asset);
    const body = await this.dataClient().get('/chart/v3/charts', { AssetType: 'Stock', Uic: d.uic, Horizon: horizon, Count: want });
    const candles = toSaxoCandles(body?.Data);
    const delayed = toNum(body?.ChartInfo?.DelayedByMinutes);
    this.bars.set(key, { at: this.now(), candles, asked: want, delayed: delayed > 0 ? delayed : 0 });
    return candles.slice(-limit);
  }

  /** Bid and ask in one read: Map(id -> { bid, ask, delayed }). Saxo leaves them out without market data rights. */
  async quotes(assets) {
    const byUic = new Map();
    for (const a of assets) byUic.set((await this.resolve(a)).uic, a.id);
    const body = await this.dataClient().get('/trade/v1/infoprices/list', { AssetType: 'Stock', Uics: [...byUic.keys()].join(','), FieldGroups: 'Quote' });
    const out = new Map();
    for (const row of Array.isArray(body?.Data) ? body.Data : []) {
      const id = byUic.get(toNum(row?.Uic));
      const [bid, ask] = [toNum(row?.Quote?.Bid), toNum(row?.Quote?.Ask)];
      if (id && bid > 0 && ask > 0) out.set(id, { bid, ask, delayed: toNum(row.Quote.DelayedByMinutes) ?? 0 });
    }
    return out;
  }

  /** Saxo says with each chart how late it is. */
  priceSource(asset) {
    const read = [...this.bars].find(([key]) => key.startsWith(`${asset.id}|`))?.[1];
    if (!read) return { kind: 'unknown', text: 'Exchange prices through Saxo', note: 'Saxo says if they are late once the first prices have come.' };
    return read.delayed > 0
      ? { kind: 'delayed', text: `Exchange prices through Saxo, ${read.delayed} minutes late`, note: 'Real time needs a market data subscription at Saxo for that exchange.' }
      : { kind: 'official', text: 'Exchange prices through Saxo, real time', note: 'Saxo reports no delay.' };
  }

  async clock(asset) {
    const d = await this.resolve(asset);
    const body = await this.schedules.wrap(d.uic, () => this.dataClient().get(`/ref/v1/instruments/tradingschedule/${d.uic}/Stock`));
    const c = scheduleToClock(body, this.now());
    if (!c) throw new Error('Saxo sent a trading schedule the bot cannot read');
    if (!c.isOpen && c.nextOpen === null) this.schedules.map.delete(d.uic); // past the schedule: ask again next time
    return c;
  }

  async search(text) {
    const q = String(text).trim().slice(0, 40);
    const body = await this.dataClient().get('/ref/v1/instruments', { Keywords: q, AssetTypes: 'Stock', $top: 20 });
    return (Array.isArray(body?.Data) ? body.Data : [])
      .filter(x => x?.AssetType === 'Stock' && typeof x.Symbol === 'string' && /^[A-Z]{3}$/.test(x.CurrencyCode || ''))
      .map(x => {
        const [symbol, exchange] = toText(x.Symbol, 30).split(':');
        return { spec: `saxo:${symbol?.toUpperCase()}:${String(exchange || '').toLowerCase()}`, symbol: symbol?.toUpperCase(), exchange: String(exchange || '').toLowerCase(), currency: x.CurrencyCode, name: toText(x.Description, 80) };
      })
      .filter(r => { try { parseSaxo(r.spec.slice(5)); return true; } catch { return false; } })
      .slice(0, 16);
  }

  /**
   * Paper fee model. Saxo's prices depend on the account tier and market, so these are settings
   * (defaults are rough estimates, shown as such); real orders use the commission Saxo's precheck reports.
   */
  fees() {
    return {
      pct: 0,
      commission: { pct: num('SAXO_COMMISSION_PCT', 0.0008), min: pos('SAXO_COMMISSION_MIN', 2) },
      fxPct: num('SAXO_FX_FEE_PCT', 0.0025),
      source: env('SAXO_COMMISSION_PCT') ? 'config' : 'estimate',
    };
  }

  /** Rate from -> to from Saxo's FX spot quote (instrument search with AssetTypes=FxSpot, then infoprices). */
  async fxRate(from, to) {
    const quote = (pair) => this.fx.wrap(pair, async () => {
      const c = this.dataClient();
      const list = await c.get('/ref/v1/instruments', { Keywords: pair, AssetTypes: 'FxSpot', $top: 5 });
      const hit = (Array.isArray(list?.Data) ? list.Data : []).find(x => String(x?.Symbol || '').toUpperCase() === pair);
      const uic = toNum(hit?.Identifier);
      if (!Number.isInteger(uic)) return null;
      const p = await c.get('/trade/v1/infoprices', { Uic: uic, AssetType: 'FxSpot', FieldGroups: 'Quote' });
      const q = p?.Quote || {};
      const mid = toNum(q.Mid) ?? (toNum(q.Bid) > 0 && toNum(q.Ask) > 0 ? (toNum(q.Bid) + toNum(q.Ask)) / 2 : null);
      return mid > 0 ? mid : null;
    });
    const direct = await quote(`${from}${to}`).catch(() => null);
    if (direct) return direct;
    const inverse = await quote(`${to}${from}`);
    return inverse ? 1 / inverse : null;
  }

  liveKeys(sandbox) {
    const e = sandbox ? 'sim' : 'live';
    const st = this.auth.status()[e];
    const missing = [...(st.appKeys ? [] : ENVS[e].keys), ...(st.loggedIn ? [] : [`Saxo ${ENVS[e].label} login`])];
    return { ok: !missing.length, missing, names: { key: ENVS[e].keys[0] } };
  }

  liveBroker({ sandbox }) { return new SaxoBroker({ venue: this, sandbox }); }

  /** Configuration section (Settings tab): read the accounts of each login (read-only). */
  async test() {
    const st = this.auth.status();
    const parts = [];
    let ok = false;
    for (const e of ['sim', 'live']) {
      if (!st[e].appKeys) continue;
      if (!st[e].loggedIn) { parts.push(`${ENVS[e].label}: app keys saved, not logged in yet.`); continue; }
      const body = await this.client(e).get('/port/v1/accounts/me');
      const n = Array.isArray(body?.Data) ? body.Data.length : 0;
      parts.push(`${ENVS[e].label}: logged in, ${n} account${n === 1 ? '' : 's'}.`);
      ok = ok || n > 0;
    }
    if (!parts.length) return { ok: false, detail: 'Add the SIM app key and secret first, then log in.' };
    return { ok, detail: parts.join(' ') };
  }
}

// ---------------------------------------------------------------- real orders (LiveDesk)

const OPEN_LOG = new Set(['Placed', 'Working', 'Changed', 'Fill']);
const CANCELED_LOG = new Set(['Cancelled', 'Expired', 'DoneForDay']);

export class SaxoBroker {
  constructor({ venue, sandbox = false, wait = sleep, fillWaitMs = 30_000 }) {
    this.venue = venue;
    this.sandbox = sandbox;
    this.env = sandbox ? 'sim' : 'live';
    this.api = venue.client(this.env);
    this.wait = wait;
    this.fillWaitMs = fillWaitMs;
    this.account = null;
    this.fees = new Map(); // orderId -> commission from the precheck
  }

  /** Logged in, and the account to use: SAXO_ACCOUNT_ID (real money) or the first account. */
  async check() {
    if (this.account) return true;
    const body = await this.api.get('/port/v1/accounts/me');
    const list = (Array.isArray(body?.Data) ? body.Data : []).filter(a => typeof a?.AccountKey === 'string' && a.AccountKey);
    if (!list.length) throw new Error(`Saxo ${ENVS[this.env].label} sent no account`);
    const want = this.sandbox ? env('SAXO_ACCOUNT_ID') : env('SAXO_LIVE_ACCOUNT_ID');
    const a = want ? list.find(x => x.AccountId === want) : list[0];
    if (!a) throw new Error('The Saxo login does not have the configured account id');
    if (!this.sandbox && !want) throw new Error('Add SAXO_LIVE_ACCOUNT_ID in the Configuration section of the Settings tab before real money');
    this.account = { key: a.AccountKey, clientKey: toText(a.ClientKey, 80), currency: toText(a.Currency, 3) };
    return true;
  }

  #details(market) { return this.venue.resolve(market, this.api); }

  async #precheck(market, side, qty) {
    const d = await this.#details(market);
    const r = await this.api.request('POST', '/trade/v2/orders/precheck', {
      body: { AccountKey: this.account.key, Uic: d.uic, AssetType: 'Stock', BuySell: side, Amount: qty, OrderType: 'Market', OrderDuration: { DurationType: 'DayOrder' }, ManualOrder: false, FieldGroups: ['Costs'] },
    });
    if (r?.PreCheckResult && r.PreCheckResult !== 'Ok') throw new Error(`Saxo precheck: ${toText(r.ErrorInfo?.Message || r.PreCheckResult, 160)}`);
    const fee = toNum(r?.Cost?.Commission);
    const rate = toNum(r?.InstrumentToAccountConversionRate);
    return { fee: fee >= 0 && fee < 1e6 ? fee : 0, rate: rate > 0 ? rate : null };
  }

  /** Cash for this instrument, in its currency (Saxo converts at its rate when the order fills). */
  async freeCash(market) {
    await this.check();
    const b = await this.api.get('/port/v1/balances/me');
    const cash = toNum(b?.CashAvailableForTrading) ?? 0;
    if (!(cash > 0)) throw new Error('No cash available for trading in the Saxo account');
    const { rate } = await this.#precheck(market, 'Buy', 1);
    if (!rate) throw new Error('Saxo sent no conversion rate');
    return cash / rate;
  }

  async minCost(market, price) { return price; }

  quoteOf(market) { return this.venue.instruments.get(parseSaxo(market).key)?.currency || 'USD'; }

  async marketOpen(market) { return (await this.venue.clock({ id: `saxo:${market}`, venue: 'saxo' })).isOpen; }

  async #place(market, order) {
    const d = await this.#details(market);
    const ref = `bot-${crypto.randomBytes(8).toString('hex')}`;
    const r = await this.api.request('POST', '/trade/v2/orders', {
      body: { AccountKey: this.account.key, Uic: d.uic, AssetType: 'Stock', ManualOrder: false, ExternalReference: ref, ...order },
      headers: { 'x-request-id': ref },
      retry: false,
    });
    const id = toText(r?.OrderId, 40);
    if (!/^\d{1,30}$/.test(id)) throw new Error('Saxo did not return an order id');
    return id;
  }

  async #filled(market, orderId) {
    const until = Date.now() + this.fillWaitMs;
    for (;;) {
      const st = await this.order(market, orderId);
      if (st.status === 'filled') return st;
      if (st.status === 'canceled') throw new Error('Saxo cancelled the order');
      if (Date.now() > until) {
        await this.cancel(market, orderId).catch(() => {});
        throw new Error('the order did not fill in time and was cancelled');
      }
      await this.wait(1000);
    }
  }

  async buy(market, cost, refPrice) {
    await this.check();
    const qty = wholeShares(cost, refPrice * 1.01);
    if (qty < 1) throw new Error(`one share (about ${refPrice.toFixed(2)}) costs more than the ${cost.toFixed(2)} allowed`);
    const { fee } = await this.#precheck(market, 'Buy', qty);
    const orderId = await this.#place(market, { BuySell: 'Buy', Amount: qty, OrderType: 'Market', OrderDuration: { DurationType: 'DayOrder' } });
    this.fees.set(orderId, fee);
    const f = await this.#filled(market, orderId);
    return { orderId, qty: f.qty, price: f.price, fee: f.fee };
  }

  async sell(market, qty) {
    await this.check();
    const n = Math.floor(qty + 1e-9);
    if (n < 1) throw new Error('nothing to sell');
    const { fee } = await this.#precheck(market, 'Sell', n);
    const orderId = await this.#place(market, { BuySell: 'Sell', Amount: n, OrderType: 'Market', OrderDuration: { DurationType: 'DayOrder' } });
    this.fees.set(orderId, fee);
    const f = await this.#filled(market, orderId);
    return { orderId, qty: f.qty, price: f.price, fee: f.fee };
  }

  /** Stop kept at Saxo: StopIfTraded, good till cancelled. */
  async placeStop(market, qty, stop) {
    await this.check();
    const d = await this.#details(market);
    const tick = d.tick || 0.01;
    const price = Number((Math.floor(stop / tick + 1e-9) * tick).toFixed(6));
    const orderId = await this.#place(market, { BuySell: 'Sell', Amount: Math.floor(qty + 1e-9), OrderType: 'StopIfTraded', OrderPrice: price, OrderDuration: { DurationType: 'GoodTillCancel' } });
    return { orderId, expires: false };
  }

  async cancel(market, orderId) {
    await this.check();
    if (!/^\d{1,30}$/.test(String(orderId))) throw new Error('bad order id');
    await this.api.request('DELETE', `/trade/v2/orders/${orderId}`, { query: { AccountKey: this.account.key } });
    for (let i = 0; i < 10; i++) {
      if ((await this.order(market, orderId)).status !== 'open') return;
      await this.wait(1000);
    }
    throw new Error('Saxo did not confirm the cancel in time');
  }

  /** Open (in /port/v1/orders/me), else its last entry in the order activity log. */
  async order(market, orderId) {
    await this.check();
    const id = String(orderId);
    const open = await this.api.get('/port/v1/orders/me');
    const o = (Array.isArray(open?.Data) ? open.Data : []).find(x => String(x?.OrderId) === id);
    if (o) return { status: 'open', price: null, qty: toNum(o.Amount), fee: 0 };
    const log = await this.api.get('/cs/v1/audit/orderactivities', { OrderId: id, EntryType: 'Last', AccountKey: this.account.key });
    const e = (Array.isArray(log?.Data) ? log.Data : []).find(x => String(x?.OrderId) === id);
    if (!e) return { status: 'open', price: null, qty: null, fee: 0 }; // the log can lag a moment behind
    const fee = this.fees.get(id) ?? 0;
    if (e.Status === 'FinalFill') return { status: 'filled', price: toNum(e.AveragePrice) ?? toNum(e.ExecutionPrice), qty: toNum(e.FilledAmount) ?? toNum(e.Amount), fee };
    if (CANCELED_LOG.has(e.Status)) {
      const filled = toNum(e.FilledAmount) ?? 0;
      return filled > 0 ? { status: 'filled', price: toNum(e.AveragePrice), qty: filled, fee } : { status: 'canceled', price: null, qty: 0, fee: 0 };
    }
    if (OPEN_LOG.has(e.Status)) return { status: 'open', price: null, qty: toNum(e.Amount), fee: 0 };
    return { status: 'canceled', price: null, qty: 0, fee: 0 };
  }

  async held(market) {
    await this.check();
    const d = await this.#details(market);
    const body = await this.api.get('/port/v1/positions/me');
    return Math.max(0, (Array.isArray(body?.Data) ? body.Data : [])
      .filter(p => toNum(p?.PositionBase?.Uic) === d.uic && p?.PositionBase?.AssetType === 'Stock' && (!p.PositionBase.AccountKey || p.PositionBase.AccountKey === this.account.key))
      .reduce((s, p) => s + (toNum(p.PositionBase.Amount) || 0), 0));
  }

  async openOrders() {
    await this.check();
    const body = await this.api.get('/port/v1/orders/me');
    return (Array.isArray(body?.Data) ? body.Data : [])
      .filter(o => !o?.AccountKey || o.AccountKey === this.account.key)
      .map(o => ({ orderId: toText(String(o.OrderId), 40), symbol: String(toNum(o.Uic) ?? ''), side: o.BuySell === 'Buy' ? 'buy' : 'sell', qty: toNum(o.Amount), type: toText(o.OpenOrderType, 20), stop: o.OpenOrderType === 'StopIfTraded' ? toNum(o.Price) : null }));
  }

  async positions() {
    await this.check();
    const body = await this.api.get('/port/v1/positions/me');
    return (Array.isArray(body?.Data) ? body.Data : [])
      .filter(p => p?.PositionBase?.AssetType === 'Stock')
      .map(p => ({ symbol: String(toNum(p.PositionBase.Uic) ?? ''), qty: toNum(p.PositionBase.Amount), avgPrice: toNum(p.PositionBase.OpenPrice), currency: '' }));
  }

  async cash() {
    await this.check();
    const b = await this.api.get('/port/v1/balances/me');
    return { currency: toText(b?.Currency, 3), available: toNum(b?.CashAvailableForTrading), total: toNum(b?.TotalValue) };
  }
}

// ---------------------------------------------------------------- registration

export const saxo = registerVenue(new SaxoVenue());

addService({
  id: 'saxo',
  platform: 'saxo',
  name: 'Saxo',
  about: 'Stocks through the Saxo OpenAPI. Create an app on the Saxo developer portal (SIM first) with the redirect address shown below, save its key and secret, then log in. Login tokens are kept only in the encrypted file.',
  test: true,
  oauth: () => saxo.oauthView(),
  fields: [
    { env: 'SAXO_APP_KEY', label: 'SIM app key', hint: 'From your SIM app on the developer portal ("Application details").', link: 'https://www.developer.saxo/openapi/appmanagement', required: true, secret: true, apply: 'now' },
    { env: 'SAXO_APP_SECRET', label: 'SIM app secret', hint: 'The secret of the same SIM app.', link: 'https://www.developer.saxo/openapi/appmanagement', required: true, secret: true, apply: 'now' },
    { env: 'SAXO_ACCOUNT_ID', label: 'SIM account ID', hint: 'Optional: the first SIM account is used.', link: 'https://www.developer.saxo/openapi/learn/environments', secret: false, apply: 'now' },
    { env: 'SAXO_COMMISSION_PCT', kind: 'decimal', label: 'Paper commission (share of the trade)', hint: 'Optional, for paper fees: 0.0008 = 0.08%. Default is an estimate: check the price list for your account tier.', secret: false, apply: 'restart' },
    { env: 'SAXO_COMMISSION_MIN', kind: 'decimal', label: 'Paper minimum commission', hint: 'Optional, in the instrument currency. Default 2 (an estimate).', secret: false, apply: 'restart' },
    { env: 'SAXO_FX_FEE_PCT', kind: 'decimal', label: 'Currency conversion fee', hint: 'Optional: 0.0025 = 0.25%, added to the fee of stocks not in your account currency. Default is an estimate.', secret: false, apply: 'restart' },
    { env: 'SAXO_LIVE_APP_KEY', label: 'Live app key', hint: 'Needed for real money only: a separate app for the live environment.', link: 'https://www.developer.saxo/openapi/appmanagement', secret: true, apply: 'now' },
    { env: 'SAXO_LIVE_APP_SECRET', label: 'Live app secret', hint: 'The secret of the live app.', link: 'https://www.developer.saxo/openapi/appmanagement', secret: true, apply: 'now' },
    { env: 'SAXO_LIVE_ACCOUNT_ID', label: 'Real-money account ID', hint: 'Needed for real orders, e.g. 1234567INET. The bot refuses to trade without it.', link: 'https://www.developer.saxo/openapi/learn/environments', secret: true, apply: 'now' },
  ],
});
