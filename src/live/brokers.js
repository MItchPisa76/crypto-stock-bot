import ccxt from 'ccxt';
import { Alpaca } from '@alpacahq/alpaca-trade-api';
import config from '../config.js';
import logger from '../logger.js';
import { regulatorySellFee } from '../fees.js';
import { getVenue } from '../brokers/index.js';

/**
 * Real-order brokers. Every method is async and throws a readable Error.
 *   check()                          -> keys present, client ready (throws otherwise)
 *   buy(symbol, cost, refPrice)      -> { orderId, qty, price, fee }   market buy spending `cost` of the quote currency
 *   sell(symbol, qty, refPrice)      -> { orderId, qty, price, fee }   market sell
 *   placeStop(symbol, qty, stop)     -> { orderId, expires }           protective sell order kept on the exchange
 *   cancel(symbol, orderId)
 *   order(symbol, orderId)           -> { status: 'open'|'filled'|'canceled', price, qty, fee }
 *   held(symbol)                     -> base amount held on the exchange
 *   freeCash(symbol)                 -> spendable quote currency
 *   minCost(symbol, price)           -> smallest order value the exchange accepts
 * Fees are returned in the quote currency.
 */

const STOP_LIMIT_GAP = 0.01; // stop-limit orders sell down to 1% below the trigger
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const env = (name) => (process.env[name] || '').trim();

/** Which environment variables hold the live keys for a venue. */
export function liveKeyNames(venue) {
  const broker = getVenue(venue);
  if (broker) { const m = broker.liveKeys(false).names || {}; return { key: m.key, secret: m.secret }; }
  if (venue === 'alpaca') return { key: 'ALPACA_LIVE_API_KEY', secret: 'ALPACA_LIVE_SECRET_KEY' };
  const p = `LIVE_${venue.toUpperCase()}`;
  return { key: `${p}_API_KEY`, secret: `${p}_SECRET`, password: `${p}_PASSWORD` };
}

export function hasLiveKeys(venue, sandbox = config.live.sandbox) {
  const broker = getVenue(venue);
  if (broker) return !!broker.liveKeys(sandbox).ok;
  if (venue === 'alpaca' && sandbox) return !!(config.stocks.apiKey && config.stocks.secret); // Alpaca paper account
  const n = liveKeyNames(venue);
  return !!(env(n.key) && env(n.secret));
}

// ---------------------------------------------------------------- crypto (any ccxt exchange, spot)

export class CryptoBroker {
  constructor(venue, { sandbox = config.live.sandbox } = {}) {
    if (!ccxt.exchanges.includes(venue)) throw new Error(`Unknown exchange "${venue}"`);
    this.venue = venue;
    this.sandbox = sandbox;
    this.ex = null;
    this.ready = null;
  }

  async check() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const n = liveKeyNames(this.venue);
      if (!env(n.key) || !env(n.secret)) throw new Error(`Live keys missing: set ${n.key} and ${n.secret} in .env`);
      const ex = new ccxt[this.venue]({
        apiKey: env(n.key), secret: env(n.secret), password: env(n.password) || undefined,
        enableRateLimit: true, options: { defaultType: 'spot' },
      });
      if (this.sandbox) {
        if (!ex.urls?.test) throw new Error(`${this.venue} has no test mode. Set LIVE_SANDBOX=false to use real money there.`);
        ex.setSandboxMode(true);
      }
      await ex.loadMarkets();
      this.ex = ex;
      logger.warn(`[LIVE ${this.venue}] connected${this.sandbox ? ' (exchange TEST mode, no real money)' : ' - REAL MONEY'}`);
      return true;
    })();
    this.ready.catch(() => { this.ready = null; });
    return this.ready;
  }

  #market(symbol) {
    const m = this.ex.markets[symbol];
    if (!m) throw new Error(`${this.venue} has no market ${symbol}`);
    return m;
  }

  /** Wait until a market order reports its fill (some exchanges answer before filling). */
  async #settle(order, symbol) {
    let o = order;
    for (let i = 0; i < 10 && !(o.status === 'closed' && o.filled > 0); i++) {
      if (o.status === 'canceled' || o.status === 'rejected' || o.status === 'expired') break;
      await sleep(1000);
      o = await this.ex.fetchOrder(o.id, symbol);
    }
    if (!(o.filled > 0)) throw new Error(`order ${o.id} was not filled (status ${o.status})`);
    return o;
  }

  /** Fee in quote currency; a fee taken in the base currency also shrinks the amount received. */
  #fees(o, symbol, price) {
    const m = this.#market(symbol);
    let quoteFee = 0;
    let baseFee = 0;
    const fees = o.fees?.length ? o.fees : o.fee ? [o.fee] : [];
    for (const f of fees) {
      if (!(f?.cost > 0)) continue;
      if (f.currency === m.quote) quoteFee += f.cost;
      else if (f.currency === m.base) baseFee += f.cost;
      else quoteFee += o.filled * price * (m.taker ?? 0.001); // paid in another token (e.g. BNB): estimate
    }
    return { quoteFee: quoteFee + baseFee * price, baseFee };
  }

  async buy(symbol, cost) {
    await this.check();
    const m = this.#market(symbol);
    const o = await this.#settle(await this.ex.createMarketBuyOrderWithCost(symbol, Number(this.ex.costToPrecision(symbol, cost))), symbol);
    const price = o.average || o.cost / o.filled;
    const { quoteFee, baseFee } = this.#fees(o, symbol, price);
    const bal = await this.ex.fetchBalance();
    const qty = Math.min(o.filled - baseFee, bal.free?.[m.base] ?? Infinity);
    return { orderId: o.id, qty: Number(this.ex.amountToPrecision(symbol, qty)), price, fee: quoteFee };
  }

  async sell(symbol, qty) {
    await this.check();
    const o = await this.#settle(await this.ex.createOrder(symbol, 'market', 'sell', Number(this.ex.amountToPrecision(symbol, qty))), symbol);
    const price = o.average || o.cost / o.filled;
    return { orderId: o.id, qty: o.filled, price, fee: this.#fees(o, symbol, price).quoteFee };
  }

  async placeStop(symbol, qty, stop) {
    await this.check();
    const amount = Number(this.ex.amountToPrecision(symbol, qty));
    const trigger = Number(this.ex.priceToPrecision(symbol, stop));
    const limit = Number(this.ex.priceToPrecision(symbol, stop * (1 - STOP_LIMIT_GAP)));
    const o = await this.ex.createStopLimitOrder(symbol, 'sell', amount, limit, trigger);
    return { orderId: o.id, expires: false };
  }

  /** Trigger orders live in a separate list on some exchanges: retry with the usual flags. */
  async #withTriggerFallback(fn) {
    let last;
    for (const params of [{}, { trigger: true }, { stop: true }]) {
      try { return await fn(params); } catch (err) { last = err; if (err instanceof ccxt.AuthenticationError) break; }
    }
    throw last;
  }

  async cancel(symbol, orderId) {
    await this.check();
    try {
      await this.#withTriggerFallback((p) => this.ex.cancelOrder(orderId, symbol, p));
    } catch (err) {
      if (!(err instanceof ccxt.OrderNotFound)) throw err; // already gone is fine
    }
  }

  async order(symbol, orderId) {
    await this.check();
    const o = await this.#withTriggerFallback((p) => this.ex.fetchOrder(orderId, symbol, p));
    const status = o.status === 'closed' && o.filled > 0 ? 'filled' : o.status === 'open' ? 'open' : 'canceled';
    const price = o.average || (o.filled ? o.cost / o.filled : null);
    return { status, price, qty: o.filled, fee: status === 'filled' ? this.#fees(o, symbol, price).quoteFee : 0 };
  }

  async held(symbol) {
    await this.check();
    const bal = await this.ex.fetchBalance();
    return bal.total?.[this.#market(symbol).base] ?? 0;
  }

  async freeCash(symbol) {
    await this.check();
    const bal = await this.ex.fetchBalance();
    return bal.free?.[this.#market(symbol).quote] ?? 0;
  }

  async minCost(symbol, price) {
    await this.check();
    const l = this.#market(symbol).limits || {};
    return Math.max(l.cost?.min || 0, (l.amount?.min || 0) * price);
  }

  quoteOf(symbol) { return symbol.split('/')[1]; }
}

// ---------------------------------------------------------------- Alpaca stocks

const ALPACA_DONE = ['canceled', 'expired', 'rejected', 'done_for_day', 'replaced'];

export class AlpacaBroker {
  constructor({ sandbox = config.live.sandbox } = {}) {
    this.venue = 'alpaca';
    this.sandbox = sandbox;
    this.client = null;
  }

  async check() {
    if (this.client) return true;
    const n = liveKeyNames('alpaca');
    const keyId = this.sandbox ? config.stocks.apiKey : env(n.key);
    const secret = this.sandbox ? config.stocks.secret : env(n.secret);
    if (!keyId || !secret) {
      throw new Error(this.sandbox
        ? 'Alpaca paper keys missing: set ALPACA_API_KEY and ALPACA_SECRET_KEY in .env'
        : `Live keys missing: set ${n.key} and ${n.secret} in .env`);
    }
    // the library picks the address from `paper` only (paper-api or api.alpaca.markets, no
    // environment variable can change it); `paper` is passed always since its default is true
    this.client = new Alpaca({ keyId, secret, paper: this.sandbox });
    logger.warn(`[LIVE alpaca] ${this.sandbox ? 'paper account (no real money)' : 'LIVE account - REAL MONEY'}`);
    return true;
  }

  // the few library calls used, in one place (the library answers in camelCase: filledQty, filledAvgPrice)
  #clock() { return this.client.trading.clock.legacyClock(); }
  #getOrder(orderId) { return this.client.trading.orders.getOrderByOrderID({ orderId }); }

  async #ensureOpen() {
    const c = await this.#clock();
    if (!c.isOpen) throw new Error('the stock market is closed');
  }

  async #settle(o) {
    for (let i = 0; i < 15 && o.status !== 'filled'; i++) {
      if (ALPACA_DONE.includes(o.status)) break;
      await sleep(1000);
      o = await this.#getOrder(o.id);
    }
    if (o.status !== 'filled') throw new Error(`order ${o.id} was not filled (status ${o.status})`);
    return o;
  }

  async buy(symbol, cost) {
    await this.check();
    await this.#ensureOpen();
    const o = await this.#settle(await this.client.trading.orders.market({ symbol, notional: (Math.floor(cost * 100) / 100).toFixed(2), side: 'buy', timeInForce: 'day' }));
    return { orderId: o.id, qty: Number(o.filledQty), price: Number(o.filledAvgPrice), fee: 0 };
  }

  async sell(symbol, qty) {
    await this.check();
    await this.#ensureOpen();
    const o = await this.#settle(await this.client.trading.orders.market({ symbol, qty: String(qty), side: 'sell', timeInForce: 'day' }));
    const price = Number(o.filledAvgPrice);
    const filled = Number(o.filledQty);
    return { orderId: o.id, qty: filled, price, fee: regulatorySellFee(filled, price, config.risk.stockSellFees) };
  }

  /** Whole shares keep a stop until cancelled; fractional shares only allow day orders, re-placed each session. */
  async placeStop(symbol, qty, stop) {
    await this.check();
    const whole = Number.isInteger(Number(qty));
    const o = await this.client.trading.orders.stop({ symbol, qty: String(qty), side: 'sell', stopPrice: stop.toFixed(2), timeInForce: whole ? 'gtc' : 'day' });
    return { orderId: o.id, expires: !whole };
  }

  /** Alpaca cancels asynchronously: wait until the order is really done, so its shares are free again. */
  async cancel(symbol, orderId) {
    await this.check();
    try { await this.client.trading.orders.deleteOrderByOrderID({ orderId }); } catch (err) {
      // gone or no longer cancellable: the library's errors carry the HTTP status
      if (err?.status !== 404 && err?.status !== 422 && !/404|422|not found|already/i.test(String(err?.message || err))) throw err;
    }
    for (let i = 0; i < 10; i++) {
      const o = await this.#getOrder(orderId).catch(() => null);
      if (!o || o.status === 'filled' || ALPACA_DONE.includes(o.status)) return;
      await sleep(500);
    }
  }

  async order(symbol, orderId) {
    await this.check();
    const o = await this.#getOrder(orderId);
    const status = o.status === 'filled' ? 'filled' : ALPACA_DONE.includes(o.status) ? 'canceled' : 'open';
    const price = o.filledAvgPrice ? Number(o.filledAvgPrice) : null;
    const qty = Number(o.filledQty || 0);
    return { status, price, qty, fee: status === 'filled' ? regulatorySellFee(qty, price, config.risk.stockSellFees) : 0 };
  }

  async held(symbol) {
    await this.check();
    try { return Number((await this.client.trading.positions.getOpenPosition({ symbolOrAssetId: symbol })).qty) || 0; } catch { return 0; }
  }

  async freeCash() {
    await this.check();
    return Number((await this.client.trading.account.getAccount()).cash) || 0;
  }

  async minCost() { return 1; } // Alpaca's smallest fractional order is $1

  quoteOf() { return 'USD'; }

  async marketOpen() {
    await this.check();
    return !!(await this.#clock()).isOpen;
  }
}

const brokers = new Map();
/** One broker per venue (shared). */
export function getBroker(venue) {
  if (!brokers.has(venue)) {
    const broker = getVenue(venue);
    brokers.set(venue, broker ? broker.liveBroker({ sandbox: config.live.sandbox }) : venue === 'alpaca' ? new AlpacaBroker() : new CryptoBroker(venue));
  }
  return brokers.get(venue);
}
