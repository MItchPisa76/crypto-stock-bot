import logger from '../../logger.js';
import { registerVenue } from '../registry.js';
import { addService } from '../../secrets/catalog.js';
import { IbConnection, ibError } from './connection.js';
import { RateGate, TtlCache, cleanBars, toNum, toText, sleep, wholeShares } from '../util.js';
import { validTimeZone, zonedToUtc } from '../../utils/tz.js';
import { timeframeToMs } from '../../utils/time.js';

/**
 * Interactive Brokers through IB Gateway or TWS (TWS API). Plan and sources: docs/brokers-plan.md section 5.
 *
 * Ids: ibkr:SYMBOL[@EXCHANGE][/CURRENCY]
 *   ibkr:AAPL           US stock, SMART routing, USD
 *   ibkr:SAP@IBIS/EUR   SAP on Xetra (IBKR's code for Xetra is IBIS), in euros
 *   ibkr:SAP@IBIS       the currency is read from IBKR when the asset is added
 * The exchange is IBKR's primary exchange code; orders still use SMART routing.
 *
 * Pacing (https://interactivebrokers.github.io/tws-api/historical_limitations.html): one historical
 * request at a time, at least 10.5 s apart (at most 60 in 10 minutes), bars cached per asset and
 * refreshed at most once a minute; the live price comes from streaming market data.
 */
const env = (k, d = '') => (process.env[k] || '').trim() || d;
const int = (k, d) => { const n = parseInt(env(k), 10); return Number.isInteger(n) && n > 0 && n < 65536 ? n : d; };

export const settings = () => ({
  host: env('IBKR_HOST', '127.0.0.1'),
  port: int('IBKR_PORT', 4002), // IB Gateway paper; TWS paper is 7497
  livePort: int('IBKR_LIVE_PORT', 4001), // IB Gateway live; TWS live is 7496
  clientId: int('IBKR_CLIENT_ID', 17),
  account: env('IBKR_ACCOUNT'),
  liveAccount: env('IBKR_LIVE_ACCOUNT'),
  marketData: env('IBKR_MARKET_DATA', 'delayed') === 'live' ? 1 : 3,
  pricing: env('IBKR_PRICING', 'fixed') === 'tiered' ? 'tiered' : 'fixed',
});

const BAR_SIZES = { '1m': '1 min', '5m': '5 mins', '15m': '15 mins', '30m': '30 mins', '1h': '1 hour', '1d': '1 day' };
const REFRESH_MS = 60_000;

/** ibkr ids: SYMBOL[@EXCHANGE][/CUR]. Throws a readable error otherwise. */
export function parseIbkr(rest) {
  const m = /^([A-Za-z0-9][A-Za-z0-9. ]{0,11})(?:@([A-Za-z0-9.]{2,12}))?(?:\/([A-Za-z]{3}))?$/.exec(String(rest).trim());
  if (!m) throw new Error('IBKR ids look like ibkr:AAPL, ibkr:SAP@IBIS or ibkr:SAP@IBIS/EUR (ticker, @exchange, /currency)');
  const symbol = m[1].trim().toUpperCase();
  const exchange = m[2] ? m[2].toUpperCase() : null;
  const currency = m[3] ? m[3].toUpperCase() : exchange ? null : 'USD';
  const key = `${symbol}${exchange ? `@${exchange}` : ''}${m[3] ? `/${currency}` : ''}`;
  return { symbol, exchange, currency, key, wholeShares: true };
}

/**
 * Regular trading hours from contract details `liquidHours`, both documented formats
 * (https://interactivebrokers.github.io/tws-api/classIBApi_1_1ContractDetails.html):
 *   "20180323:0930-20180323:1600;20180326:0930-20180326:1600"  (TWS 970+)
 *   "20090507:0700-1830,1830-2330;20090508:CLOSED"              (older)
 * -> { isOpen, nextOpen|null }, or null when the text cannot be read.
 */
export function parseHours(text, tzId, now = Date.now()) {
  const tz = validTimeZone(tzId) ? tzId : 'UTC';
  if (typeof text !== 'string' || !text.trim()) return null;
  const sessions = [];
  for (const day of text.split(';')) {
    const [date, ranges] = [day.slice(0, 8), day.slice(9)];
    if (!/^\d{8}$/.test(date) || !ranges || ranges === 'CLOSED') continue;
    for (const r of ranges.split(',')) {
      const m = /^(?:(\d{8}):)?(\d{4})-(?:(\d{8}):)?(\d{4})$/.exec(r.trim());
      if (!m) return null;
      const at = (d, hm) => zonedToUtc(+d.slice(0, 4), +d.slice(4, 6), +d.slice(6, 8), +hm.slice(0, 2), +hm.slice(2), tz);
      sessions.push([at(m[1] || date, m[2]), at(m[3] || date, m[4])]);
    }
  }
  if (!sessions.length && !/CLOSED/.test(text)) return null;
  const isOpen = sessions.some(([a, b]) => now >= a && now < b);
  const next = sessions.map(([a]) => a).filter(a => a > now).sort((a, b) => a - b)[0] ?? null;
  return { isOpen, nextOpen: isOpen ? null : next };
}

/** History request length for `limit` bars of `tf`, regular hours only (6.5 h a day, weekends). */
export function durationFor(tf, limit) {
  const tfMs = timeframeToMs(tf);
  if (tfMs >= 86_400_000) {
    const days = Math.ceil(limit * 1.5) + 7;
    return days > 365 ? `${Math.ceil(days / 365)} Y` : `${days} D`;
  }
  const tradingDays = Math.ceil((limit * tfMs) / (6.5 * 3_600_000));
  const days = Math.ceil(tradingDays * 1.5) + 3;
  return days > 365 ? `${Math.ceil(days / 365)} Y` : `${days} D`;
}

/** Bars from the library (time as epoch seconds with formatDate 2, or yyyyMMdd for daily bars). */
export function toCandles(bars = []) {
  return cleanBars((Array.isArray(bars) ? bars : []).map((b) => {
    const t = String(b?.time ?? '').trim();
    const ts = /^\d{8}$/.test(t) ? Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8)) : /^\d{9,11}$/.test(t) ? Number(t) * 1000 : NaN;
    return { timestamp: ts, open: toNum(b?.open), high: toNum(b?.high), low: toNum(b?.low), close: toNum(b?.close), volume: Math.max(0, toNum(b?.volume) ?? 0) };
  }));
}

/** Commission defaults from IBKR Ireland's stock pricing page (2026-12): see docs/brokers-plan.md. */
export function ibkrFees(currency, pricing = 'fixed') {
  if (currency === 'USD') {
    return pricing === 'tiered'
      ? { perShare: 0.0035, min: 0.35, maxPct: 0.01 } // plus exchange / clearing fees, not modelled
      : { perShare: 0.005, min: 1.0, maxPct: 0.01 };
  }
  // Germany (Xetra) is the verified example; other European markets are close but check yours
  return pricing === 'tiered' ? { pct: 0.0005, min: 1.25, max: 29 } : { pct: 0.0005, min: 3.0 };
}

// ---------------------------------------------------------------- the venue (market data)

export class IbkrVenue {
  constructor({ connect = (o) => new IbConnection(o), now = () => Date.now(), histGap = 10_500, searchGap = 1_100 } = {}) {
    this.id = 'ibkr';
    this.name = 'Interactive Brokers';
    this.type = 'stock';
    this.syntax = 'ibkr:AAPL, ibkr:SAP@IBIS/EUR';
    this.note = 'Needs IB Gateway or TWS running on this computer with the API enabled (Configuration, on the Settings tab). Whole shares only. Prices are delayed 15 to 20 minutes unless you have an IBKR market data subscription.';
    this.presets = ['AAPL', 'MSFT', 'SAP@IBIS/EUR', 'SIE@IBIS/EUR', 'ASML@AEB/EUR'];
    this.demo = {
      currency: 'USD',
      search: [
        { spec: 'ibkr:SAP@IBIS/EUR', symbol: 'SAP', exchange: 'IBIS', currency: 'EUR', name: 'SAP SE (demo)' },
        { spec: 'ibkr:SAP@NYSE/USD', symbol: 'SAP', exchange: 'NYSE', currency: 'USD', name: 'SAP SE ADR (demo)' },
        { spec: 'ibkr:AAPL@NASDAQ/USD', symbol: 'AAPL', exchange: 'NASDAQ', currency: 'USD', name: 'Apple Inc (demo)' },
      ],
    };
    this.makeConnection = connect;
    this.now = now;
    this.conn = null;
    this.histGate = new RateGate({ minMs: histGap, now });
    this.searchGate = new RateGate({ minMs: searchGap, now });
    this.details = new TtlCache(6 * 3_600_000, now);
    this.bars = new Map(); // asset id + tf -> { at, candles, inflight }
    this.prices = new Map(); // conId -> getter
  }

  connection() {
    if (!this.conn) {
      const s = settings();
      this.conn = this.makeConnection({ host: s.host, port: s.port, clientId: s.clientId, marketDataType: s.marketData, label: 'IBKR data' });
    }
    return this.conn;
  }

  parse(rest) { return parseIbkr(rest); }

  /** Contract details for an asset (cached): the one matching its exchange and currency. */
  async resolve(asset) {
    const p = typeof asset === 'string' ? parseIbkr(asset) : parseIbkr(asset.id.slice(asset.venue.length + 1));
    return this.details.wrap(p.key, async () => {
      const query = { symbol: p.symbol, secType: 'STK', exchange: 'SMART', ...(p.exchange ? { primaryExch: p.exchange } : {}), ...(p.currency ? { currency: p.currency } : {}) };
      const list = (await this.connection().details(query)) || [];
      const found = list.map(d => ({
        conId: toNum(d?.contract?.conId),
        symbol: toText(d?.contract?.symbol, 20),
        primaryExch: toText(d?.contract?.primaryExch, 20),
        currency: toText(d?.contract?.currency, 3),
        name: toText(d?.longName, 80),
        timeZoneId: toText(d?.timeZoneId, 40),
        liquidHours: toText(d?.liquidHours, 4000),
        minTick: toNum(d?.minTick),
      })).filter(d => d.conId && /^[A-Z]{3}$/.test(d.currency));
      if (!found.length) throw new Error(`IBKR does not know ${p.key}: check the ticker and the exchange code (use Search)`);
      const ccys = [...new Set(found.map(d => d.currency))];
      if (ccys.length > 1) throw new Error(`${p.key} trades in ${ccys.join(' and ')} on IBKR: add the currency, e.g. ibkr:${p.key}/${ccys[0]}`);
      return found[0];
    });
  }

  contractOf(d) { return { conId: d.conId, exchange: 'SMART', currency: d.currency, secType: 'STK', symbol: d.symbol }; }

  async instrument(asset) {
    const d = await this.resolve(asset);
    return { currency: d.currency, name: d.name, exchange: d.primaryExch, conId: d.conId };
  }

  async candles(asset, tf, { limit = 150 } = {}) {
    const size = BAR_SIZES[tf];
    if (!size) throw new Error(`IBKR candle sizes: ${Object.keys(BAR_SIZES).join(', ')}`);
    const key = `${asset.id}|${tf}`;
    const now = this.now();
    let entry = this.bars.get(key);
    const stale = !entry || now - entry.at >= REFRESH_MS || limit > (entry.asked ?? 0);
    if (stale && !entry?.inflight) {
      const d = await this.resolve(asset);
      const want = Math.max(limit, entry?.asked ?? 0);
      const job = this.histGate.run(() => this.connection().historical(this.contractOf(d), durationFor(tf, want), size, 1))
        .then((bars) => { const candles = toCandles(bars); this.bars.set(key, { at: this.now(), candles, asked: want }); return candles; })
        .catch((err) => { const e = this.bars.get(key); if (e) { delete e.inflight; e.error = err; } throw err; });
      job.catch(() => {}); // a failed refresh is reported below, not as an unhandled rejection
      entry = this.bars.get(key) || { at: 0, candles: [], asked: 0 };
      entry.inflight = job;
      this.bars.set(key, entry);
    }
    entry = this.bars.get(key);
    const candles = !entry.candles.length ? await entry.inflight : entry.candles;
    // cached bars are fine for a while; after 5 failed minutes the feed should show the problem
    if (entry.error && now - entry.at > 5 * REFRESH_MS) { const err = entry.error; delete entry.error; throw err; }
    const out = candles.slice(-limit);
    // the forming candle from the streaming price, so stops and the dashboard follow the market between refreshes
    const live = await this.lastPrice(asset).catch(() => null);
    const tfMs = timeframeToMs(tf);
    const start = Math.floor(now / tfMs) * tfMs;
    if (live?.price > 0 && out.length && start > out[out.length - 1].timestamp) {
      out.push({ timestamp: start, open: live.price, high: live.price, low: live.price, close: live.price, volume: 0 });
    }
    return out;
  }

  /** Latest price from streaming market data (live, or delayed 15-20 min without a subscription). */
  async lastPrice(asset) {
    const d = await this.resolve(asset);
    if (!this.prices.has(d.conId)) this.prices.set(d.conId, await this.connection().watchPrice(this.contractOf(d)));
    const t = this.prices.get(d.conId)();
    return t ? { price: t.price ?? t.bid, delayed: t.delayed } : null;
  }

  /** Bid and ask from the same streaming prices (delayed without a subscription): Map(id -> { bid, ask, delayed }). */
  async quotes(assets) {
    const out = new Map();
    for (const a of assets) {
      await this.lastPrice(a); // starts the stream the first time
      const t = this.prices.get((await this.resolve(a)).conId)?.();
      if (t?.bid > 0 && t?.ask > 0) out.set(a.id, { bid: t.bid, ask: t.ask, delayed: t.delayed ? 15 : 0 });
    }
    return out;
  }

  priceSource() {
    return settings().marketData === 'live'
      ? { kind: 'official', text: 'Exchange prices through IBKR, real time', note: 'Real time only on the exchanges your IBKR market data subscription covers.' }
      : { kind: 'delayed', text: 'Exchange prices through IBKR, 15 to 20 minutes late', note: 'Real time needs an IBKR market data subscription for that exchange and "Price data" set to live (Settings of Interactive Brokers, Connections tab).' };
  }

  async clock(asset) {
    const d = await this.resolve(asset);
    const h = parseHours(d.liquidHours, d.timeZoneId, this.now());
    if (!h) throw new Error('IBKR sent trading hours the bot cannot read');
    if (!h.isOpen && h.nextOpen === null) this.details.map.delete(parseIbkr(asset.id.slice(asset.venue.length + 1)).key); // past the schedule: look it up again
    return h;
  }

  async search(text) {
    const list = await this.searchGate.run(() => this.connection().matching(String(text).slice(0, 40)));
    return (list || [])
      .map(x => x?.contract || {})
      .filter(c => c.secType === 'STK' && /^[A-Z]{3}$/.test(c.currency || '') && c.symbol && c.primaryExch)
      .slice(0, 16)
      .map(c => {
        const symbol = toText(c.symbol, 12).toUpperCase();
        const exchange = toText(c.primaryExch, 12).toUpperCase();
        const currency = toText(c.currency, 3);
        return { spec: `ibkr:${symbol}@${exchange}/${currency}`, symbol, exchange, currency, name: toText(c.description, 80) };
      })
      .filter(r => { try { parseIbkr(r.spec.slice(5)); return true; } catch { return false; } });
  }

  fees(asset) {
    return { pct: 0, commission: ibkrFees(asset.currency || 'USD', settings().pricing), fxPct: Number(env('IBKR_FX_FEE_PCT', '0.00002')) || 0, source: 'model' };
  }

  /** Rate from -> to from IBKR's IDEALPRO currency quote (CASH contract, as in basic_contracts.html). */
  async fxRate(from, to) {
    const quote = async (sym, ccy) => {
      const t = await this.connection().snapshot({ symbol: sym, secType: 'CASH', currency: ccy, exchange: 'IDEALPRO' });
      const mid = t.bid > 0 && t.ask > 0 ? (t.bid + t.ask) / 2 : t.price ?? t.close;
      return mid > 0 ? mid : null;
    };
    const direct = await quote(from, to).catch(() => null);
    if (direct) return direct;
    const inverse = await quote(to, from);
    return inverse ? 1 / inverse : null;
  }

  liveKeys(sandbox) {
    const s = settings();
    if (sandbox) return { ok: true, missing: [], names: { key: 'IBKR_PORT' } };
    return { ok: !!s.liveAccount, missing: s.liveAccount ? [] : ['IBKR_LIVE_ACCOUNT'], names: { key: 'IBKR_LIVE_ACCOUNT' } };
  }

  liveBroker({ sandbox }) { return new IbkrBroker({ venue: this, sandbox }); }

  /** Configuration section (Settings tab): connect and read the account list (read-only). */
  async test() {
    const conn = this.connection();
    const accounts = await conn.managedAccounts();
    const s = settings();
    const n = Array.isArray(accounts) ? accounts.length : 0;
    const seen = s.account && Array.isArray(accounts) && !accounts.includes(s.account) ? ' The paper account ID you saved is not among them.' : '';
    return { ok: n > 0 && !seen, detail: `IB Gateway / TWS answered on port ${s.port} with ${n} account${n === 1 ? '' : 's'}.${seen}` };
  }
}

// ---------------------------------------------------------------- real orders (LiveDesk)

const OPEN_STATES = new Set(['ApiPending', 'PendingSubmit', 'PreSubmitted', 'Submitted', 'PendingCancel', 'Unknown']);
const DONE_CANCELED = new Set(['Cancelled', 'ApiCancelled', 'Inactive']);

export class IbkrBroker {
  constructor({ venue, sandbox = false, connect = null, wait = sleep, fillWaitMs = 30_000 }) {
    this.venue = venue;
    this.sandbox = sandbox;
    const s = settings();
    this.account = sandbox ? s.account : s.liveAccount;
    this.conn = (connect || venue.makeConnection)({ host: s.host, port: sandbox ? s.port : s.livePort, clientId: s.clientId + 1, marketDataType: s.marketData, label: sandbox ? 'IBKR paper orders' : 'IBKR REAL orders' });
    this.wait = wait;
    this.fillWaitMs = fillWaitMs;
    this.checked = false;
  }

  /** Connected, and the account is one this login manages (real money: IBKR_LIVE_ACCOUNT must be set). */
  async check() {
    if (!this.sandbox && !this.account) throw new Error('Add IBKR_LIVE_ACCOUNT in the Configuration section of the Settings tab before real money');
    const accounts = await this.conn.managedAccounts();
    if (!Array.isArray(accounts) || !accounts.length) throw new Error('IBKR sent no account');
    if (this.account && !accounts.includes(this.account)) throw new Error('The IBKR login on this port does not manage the configured account: check the port and the account id');
    if (!this.account) this.account = accounts[0]; // paper: the first account
    this.checked = true;
    return true;
  }

  async #details(market) { return this.venue.resolve(market); }

  async freeCash(market) {
    await this.check();
    const d = await this.#details(market);
    const sum = await this.conn.accountSummary(`$LEDGER:${d.currency}`, this.account);
    const cash = toNum(sum?.CashBalance?.[d.currency]) ?? 0;
    if (!(cash > 0)) throw new Error(`No ${d.currency} cash in the IBKR account: convert some to ${d.currency} in IBKR first (the bot does not convert currencies)`);
    return cash;
  }

  async minCost(market, price) { return price; } // one whole share

  quoteOf(market) { return parseIbkr(market).currency || 'USD'; }

  async marketOpen(market) {
    return (await this.venue.clock({ id: `ibkr:${market}`, venue: 'ibkr' })).isOpen;
  }

  async #place(market, order) {
    const d = await this.#details(market);
    const id = await this.conn.place(this.venue.contractOf(d), { account: this.account, transmit: true, ...order });
    if (!Number.isInteger(id)) throw new Error('IBKR did not return an order id');
    return id;
  }

  /** Wait for a market order to fill; cancel it if it does not fill in time. */
  async #filled(market, orderId) {
    const until = Date.now() + this.fillWaitMs;
    for (;;) {
      const st = await this.order(market, orderId);
      if (st.status === 'filled') return st;
      if (st.status === 'canceled') throw new Error('IBKR cancelled the order');
      if (Date.now() > until) {
        await this.cancel(market, orderId).catch(() => {});
        throw new Error('the order did not fill in time and was cancelled');
      }
      await this.wait(1000);
    }
  }

  async buy(market, cost, refPrice) {
    await this.check();
    const qty = wholeShares(cost, refPrice * 1.01); // room for the price moving before the fill
    if (qty < 1) throw new Error(`one share (about ${refPrice.toFixed(2)}) costs more than the ${cost.toFixed(2)} allowed`);
    const orderId = await this.#place(market, { action: 'BUY', orderType: 'MKT', totalQuantity: qty, tif: 'DAY' });
    const f = await this.#filled(market, orderId);
    return { orderId: String(orderId), qty: f.qty, price: f.price, fee: f.fee };
  }

  async sell(market, qty) {
    await this.check();
    const n = Math.floor(qty + 1e-9);
    if (n < 1) throw new Error('nothing to sell');
    const orderId = await this.#place(market, { action: 'SELL', orderType: 'MKT', totalQuantity: n, tif: 'DAY' });
    const f = await this.#filled(market, orderId);
    return { orderId: String(orderId), qty: f.qty, price: f.price, fee: f.fee };
  }

  /** Stop order kept at IBKR (good till cancelled), regular hours only. */
  async placeStop(market, qty, stop) {
    await this.check();
    const d = await this.#details(market);
    const tick = d.minTick > 0 ? d.minTick : 0.01;
    const aux = Math.floor(stop / tick + 1e-9) * tick;
    const orderId = await this.#place(market, { action: 'SELL', orderType: 'STP', auxPrice: Number(aux.toFixed(6)), totalQuantity: Math.floor(qty + 1e-9), tif: 'GTC', outsideRth: false });
    return { orderId: String(orderId), expires: false };
  }

  async cancel(market, orderId) {
    await this.conn.cancel(Number(orderId));
    for (let i = 0; i < 10; i++) {
      const st = await this.order(market, orderId);
      if (st.status !== 'open') return;
      await this.wait(1000);
    }
    throw new Error('IBKR did not confirm the cancel in time');
  }

  /** Open at IBKR, filled (from today's executions, with the reported commission) or gone. */
  async order(market, orderId) {
    const id = Number(orderId);
    const open = (await this.conn.openOrders()) || [];
    const o = open.find(x => x?.orderId === id);
    const status = o?.orderStatus?.status || o?.orderState?.status;
    if (o && status === 'Filled') return this.#fill(id, o);
    if (o && OPEN_STATES.has(status)) return { status: 'open', price: null, qty: toNum(o.order?.totalQuantity), fee: 0 };
    if (o && DONE_CANCELED.has(status)) return { status: 'canceled', price: null, qty: 0, fee: 0 };
    return this.#fill(id, o);
  }

  async #fill(id, o) {
    const execs = ((await this.conn.executions({ acctCode: this.account })) || []).filter(e => e?.execution?.orderId === id);
    if (!execs.length) {
      const st = o?.orderStatus;
      if (st?.status === 'Filled' && toNum(st.avgFillPrice) > 0) return { status: 'filled', price: toNum(st.avgFillPrice), qty: toNum(st.filled), fee: 0 };
      return { status: 'canceled', price: null, qty: 0, fee: 0 };
    }
    const qty = execs.reduce((s, e) => s + (toNum(e.execution.shares) || 0), 0);
    const price = execs.reduce((s, e) => s + (toNum(e.execution.shares) || 0) * (toNum(e.execution.price) || 0), 0) / (qty || 1);
    const ids = new Set(execs.map(e => e.execution.execId));
    const reports = ((await this.conn.commissions({ acctCode: this.account }).catch(() => [])) || []).filter(c => ids.has(c?.execId));
    const fee = reports.reduce((s, c) => s + (toNum(c.commission) > 0 && toNum(c.commission) < 1e6 ? toNum(c.commission) : 0), 0);
    const remaining = toNum(o?.orderStatus?.remaining) ?? 0;
    return { status: remaining > 0 ? 'open' : 'filled', price, qty, fee };
  }

  async held(market) {
    await this.check();
    const d = await this.#details(market);
    const p = ((await this.conn.positions(this.account)) || []).find(x => toNum(x?.contract?.conId) === d.conId);
    return Math.max(0, toNum(p?.pos) ?? 0);
  }

  async openOrders() {
    await this.check();
    return ((await this.conn.openOrders()) || [])
      .filter(o => !this.account || o?.order?.account === this.account)
      .map(o => ({ orderId: String(o.orderId), symbol: toText(o.contract?.symbol, 20), side: o.order?.action === 'BUY' ? 'buy' : 'sell', qty: toNum(o.order?.totalQuantity), type: toText(o.order?.orderType, 10), stop: toNum(o.order?.auxPrice) }));
  }

  async positions() {
    await this.check();
    return ((await this.conn.positions(this.account)) || []).map(p => ({ symbol: toText(p.contract?.symbol, 20), qty: toNum(p.pos), avgPrice: toNum(p.avgCost), currency: toText(p.contract?.currency, 3) }));
  }

  async cash() {
    await this.check();
    const sum = await this.conn.accountSummary('TotalCashValue,NetLiquidation', this.account);
    const [currency, total] = Object.entries(sum?.NetLiquidation || {})[0] || ['', null];
    return { currency, available: toNum(sum?.TotalCashValue?.[currency]), total: toNum(total) };
  }
}

// ---------------------------------------------------------------- registration

export const ibkr = registerVenue(new IbkrVenue());

addService({
  id: 'ibkr',
  platform: 'ibkr',
  name: 'Interactive Brokers',
  about: 'Stocks through IB Gateway or TWS running on this computer, with "Enable ActiveX and Socket Clients" on. Paper account first: a separate port and account.',
  test: true,
  fields: [
    { env: 'IBKR_HOST', label: 'Gateway address', hint: 'Optional: 127.0.0.1 when IB Gateway runs on this computer.', link: 'https://interactivebrokers.github.io/tws-api/initial_setup.html', secret: false, apply: 'restart' },
    { env: 'IBKR_PORT', label: 'Paper port', kind: 'number', hint: 'Optional: 4002 (IB Gateway paper). TWS paper uses 7497.', link: 'https://interactivebrokers.github.io/tws-api/initial_setup.html', secret: false, apply: 'restart' },
    { env: 'IBKR_CLIENT_ID', label: 'Client ID', kind: 'number', hint: 'Optional: 17. Any number not used by another program on the same gateway (the bot also uses the next one).', link: 'https://interactivebrokers.github.io/tws-api/connection.html', secret: false, apply: 'restart' },
    { env: 'IBKR_ACCOUNT', label: 'Paper account ID', hint: 'Optional: the first account of the paper login is used. Shown top right in TWS or the Client Portal.', link: 'https://www.interactivebrokers.ie/sso/Login', secret: true, apply: 'restart' },
    { env: 'IBKR_MARKET_DATA', label: 'Price data', kind: 'choice', choices: ['delayed', 'live'], hint: 'delayed works without a subscription (15 to 20 minutes late); live needs an IBKR market data subscription.', link: 'https://interactivebrokers.github.io/tws-api/market_data_type.html', secret: false, apply: 'restart' },
    { env: 'IBKR_PRICING', label: 'Commission plan', kind: 'choice', choices: ['fixed', 'tiered'], hint: 'Used for the paper fees. Your plan is in the Client Portal settings.', link: 'https://www.interactivebrokers.ie/en/pricing/commissions-stocks.php', secret: false, apply: 'restart' },
    { env: 'IBKR_LIVE_PORT', label: 'Real-money port', kind: 'number', hint: 'Optional: 4001 (IB Gateway live). TWS live uses 7496.', link: 'https://interactivebrokers.github.io/tws-api/initial_setup.html', secret: false, apply: 'restart' },
    { env: 'IBKR_LIVE_ACCOUNT', label: 'Real-money account ID', hint: 'Needed for real orders. The bot refuses to trade if the login on the real-money port does not manage this account.', link: 'https://www.interactivebrokers.ie/sso/Login', secret: true, apply: 'restart' },
  ],
});

logger.debug?.('IBKR venue registered');
export { ibError };
