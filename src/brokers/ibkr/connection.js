import logger from '../../logger.js';
import { sleep } from '../util.js';

/**
 * One connection to IB Gateway or TWS through @stoqey/ib (a port of IBKR's Java client 10.32,
 * https://github.com/stoqey/ib). This is the only file that touches the library; the venue and the
 * broker talk to the small interface below, so tests use a fake.
 *
 *   connect(), connected, managedAccounts(), details(contract), matching(pattern),
 *   historical(contract, duration, barSize, useRTH), watchPrice(contract) -> () => last tick,
 *   snapshot(contract), accountSummary(tags), positions(), openOrders(), place(contract, order),
 *   cancel(orderId), executions(filter), commissions(filter), disconnect()
 *
 * IBApiNext reconnects on its own (reconnectInterval) and re-sends market data subscriptions after a
 * reconnect, which covers the nightly restart of TWS / IB Gateway
 * (https://interactivebrokers.github.io/tws-api/initial_setup.html). Codes from
 * https://interactivebrokers.github.io/tws-api/message_codes.html.
 */
const CODE_TEXT = {
  100: 'too many messages per second to IBKR (pacing)',
  162: 'IBKR refused the historical data request (pacing or no data permission)',
  200: 'IBKR does not know this instrument',
  201: 'IBKR rejected the order',
  354: 'no market data subscription for this instrument',
  420: 'IBKR pacing limit or no market data permission',
  502: 'cannot connect: is IB Gateway or TWS running, with the API enabled on this port?',
  504: 'not connected to IB Gateway or TWS',
  1100: 'IB Gateway / TWS lost its connection to IBKR',
  10090: 'part of the market data needs a subscription',
  10197: 'no market data while the account is logged in elsewhere',
  10243: 'IBKR does not accept fractional orders through the API',
};
const INFO_CODES = new Set([1101, 1102, 2103, 2104, 2105, 2106, 2107, 2108, 2110, 2158]);

/** A readable Error from what the library rejects with ({ error, code, reqId } or an Error). */
export function ibError(e) {
  const code = Number(e?.code);
  const raw = String(e?.error?.message || e?.message || e || 'IBKR error').slice(0, 200);
  const text = CODE_TEXT[code];
  const err = new Error(text ? `${text} (IBKR ${code}${raw && !raw.includes(text) ? `: ${raw}` : ''})` : Number.isFinite(code) && code > 0 ? `IBKR ${code}: ${raw}` : raw);
  err.code = Number.isFinite(code) ? code : undefined;
  return err;
}

const withTimeout = (p, ms, what) => {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`IBKR did not answer ${what} within ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(t));
};

/** First value of an Observable (rxjs), with a timeout. */
function firstValue(obs, ms, what) {
  return withTimeout(new Promise((resolve, reject) => {
    const sub = obs.subscribe({
      next: (v) => { resolve(v); setTimeout(() => sub?.unsubscribe(), 0); },
      error: (e) => reject(ibError(e)),
    });
  }), ms, what);
}

export class IbConnection {
  /**
   * @param marketDataType 1 live, 3 delayed when not subscribed (IBKR sends live data with type 3 when you are subscribed:
   *                       https://interactivebrokers.github.io/tws-api/market_data_type.html)
   */
  constructor({ host = '127.0.0.1', port = 4002, clientId = 17, marketDataType = 3, label = 'IBKR', load = () => import('@stoqey/ib') } = {}) {
    Object.assign(this, { host, port, clientId, marketDataType, label, load });
    this.api = null;
    this.lib = null;
    this.state = 'disconnected';
    this.lastError = null;
    this.watches = new Map();
    this.connecting = null;
  }

  get connected() { return this.state === 'connected'; }

  async connect() {
    if (this.connected) return;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      this.lib = this.lib || await this.load();
      const { IBApiNext, ConnectionState } = this.lib;
      if (!this.api) {
        this.api = new IBApiNext({ host: this.host, port: this.port, reconnectInterval: 10_000 });
        this.api.connectionState.subscribe((s) => {
          const before = this.state;
          this.state = s === ConnectionState.Connected ? 'connected' : s === ConnectionState.Connecting ? 'connecting' : 'disconnected';
          if (before !== this.state && (before === 'connected' || this.state === 'connected')) logger.info(`[${this.label}] ${this.state} (${this.host}:${this.port})`);
          if (this.state === 'connected') this.api.setMarketDataType(this.marketDataType);
        });
        this.api.error.subscribe((e) => {
          const code = Number(e?.code);
          if (INFO_CODES.has(code)) return; // "market data farm connection is OK" and the like
          this.lastError = { message: ibError(e).message, code, time: Date.now() };
        });
      }
      this.api.connect(this.clientId);
      const start = Date.now();
      while (!this.connected && Date.now() - start < 10_000) await sleep(100);
      if (!this.connected) throw ibError({ code: 502, error: new Error(`${this.host}:${this.port}`) });
    })().finally(() => { this.connecting = null; });
    return this.connecting;
  }

  async #call(fn, ms = 20_000, what = '') {
    await this.connect();
    try {
      return await withTimeout(Promise.resolve(fn(this.api)), ms, what);
    } catch (e) {
      throw e instanceof Error && !('code' in e) && /did not answer/.test(e.message) ? e : ibError(e);
    }
  }

  managedAccounts() { return this.#call(api => api.getManagedAccounts(), 10_000, 'the account list'); }
  details(contract) { return this.#call(api => api.getContractDetails(contract), 20_000, 'the instrument lookup'); }
  matching(pattern) { return this.#call(api => api.getMatchingSymbols(pattern), 15_000, 'the search'); }

  historical(contract, duration, barSize, useRTH = 1) {
    const { WhatToShow } = this.lib || {};
    return this.#call(api => api.getHistoricalData(contract, undefined, duration, barSize, WhatToShow?.TRADES ?? 'TRADES', useRTH ? 1 : 0, 2), 60_000, 'the price history');
  }

  snapshot(contract) {
    return this.#call(api => api.getMarketDataSnapshot(contract, '', false), 20_000, 'the price snapshot').then(m => this.#ticks(m));
  }

  /** Streaming price: returns a getter for the latest { price, bid, ask, delayed, at } (null until the first tick). */
  async watchPrice(contract) {
    const key = JSON.stringify(contract);
    if (!this.watches.has(key)) {
      await this.connect();
      const box = { last: null };
      box.sub = this.api.getMarketData(contract, '', false, false).subscribe({
        next: (u) => { const t = this.#ticks(u.all); if (t.price > 0 || t.bid > 0) box.last = { ...t, at: Date.now() }; },
        error: (e) => { box.error = ibError(e); this.watches.delete(key); },
      });
      this.watches.set(key, box);
    }
    const box = this.watches.get(key);
    return () => box.last;
  }

  /** Last / bid / ask / close from a tick map (live tick ids, or the delayed ones 66-76). */
  #ticks(map) {
    const T = this.lib.IBApiTickType;
    const v = (id) => { const t = map?.get?.(id); return typeof t?.value === 'number' && t.value > 0 ? t.value : null; };
    const live = v(T.LAST) ?? v(T.BID) ?? v(T.CLOSE);
    const delayed = v(T.DELAYED_LAST) ?? v(T.DELAYED_BID) ?? v(T.DELAYED_CLOSE);
    return {
      price: v(T.LAST) ?? v(T.DELAYED_LAST) ?? null,
      bid: v(T.BID) ?? v(T.DELAYED_BID),
      ask: v(T.ASK) ?? v(T.DELAYED_ASK),
      close: v(T.CLOSE) ?? v(T.DELAYED_CLOSE),
      delayed: !live && !!delayed,
    };
  }

  /** { tag: { currency: number } } for the account(s), e.g. { TotalCashValue: { EUR: 1000 } } */
  async accountSummary(tags, account = null) {
    const update = await this.#call(api => firstValue(api.getAccountSummary('All', tags), 15_000, 'the account summary'), 20_000, 'the account summary');
    const out = {};
    for (const [acct, tagValues] of update.all) {
      if (account && acct !== account) continue;
      for (const [tag, values] of tagValues) {
        for (const [ccy, val] of values) {
          const n = Number(val.value);
          if (Number.isFinite(n)) ((out[tag] ||= {})[ccy || 'BASE'] = (out[tag]?.[ccy || 'BASE'] || 0) + n);
        }
      }
    }
    return out;
  }

  async positions(account = null) {
    const update = await this.#call(api => firstValue(api.getPositions(), 15_000, 'the positions'), 20_000, 'the positions');
    const out = [];
    for (const [acct, list] of update.all) if (!account || acct === account) out.push(...list);
    return out;
  }

  openOrders() { return this.#call(api => api.getAllOpenOrders(), 15_000, 'the open orders'); }
  place(contract, order) { return this.#call(api => api.placeNewOrder(contract, order), 15_000, 'the order'); }
  async cancel(orderId) { await this.connect(); this.api.cancelOrder(orderId); }
  executions(filter = {}) { return this.#call(api => api.getExecutionDetails(filter), 15_000, 'the executions'); }
  commissions(filter = {}) { return this.#call(api => api.getCommissionReport(filter), 15_000, 'the commissions'); }

  disconnect() {
    for (const box of this.watches.values()) box.sub?.unsubscribe();
    this.watches.clear();
    this.api?.disconnect();
    this.state = 'disconnected';
  }
}
