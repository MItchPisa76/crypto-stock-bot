import fs from 'fs';
import path from 'path';
import ccxt from 'ccxt';
import config from '../config.js';
import logger from '../logger.js';
import { explainError } from '../connections.js';
import { fetchWithTimeout, toNum, toText } from '../brokers/util.js';

/**
 * The list of assets an exchange really offers, for the "Add asset" dialog.
 *
 * Read-only and public: crypto lists come from ccxt `loadMarkets` (+ `fetchTickers` for the 24 h traded value)
 * on an instance made WITHOUT keys, so no private endpoint can be called; stocks come from Alpaca's assets list.
 * Each list is kept ~1 hour in memory (and on disk outside demo), concurrent requests share one download,
 * and a failure is remembered for a minute so a blocked exchange is not asked again at every click.
 * Everything from the exchange is untrusted: symbols must match strict patterns, names are trimmed text.
 *
 * Row: { id, symbol, base, quote, type: 'spot' | 'leveraged' | 'stock' | 'forex', name, volume24h, volumeUsd, active,
 *        last, change24h, high24h, low24h, takerFee, makerFee, minCost, minAmount, exchange, fractionable }
 *   volume24h = 24 h traded value in the quote currency (null when unknown); volumeUsd = rough dollar value, for sorting;
 *   last / high24h / low24h in the quote currency; change24h in percent (2.4 = +2.4 %); fees as fractions (0.001 = 0.1 %);
 *   minCost = smallest order in the quote currency, minAmount = in the base currency. Any of them null when unknown.
 */

export const TTL_MS = 60 * 60_000;
const ERROR_TTL_MS = 60_000;
const MIN_REFRESH_MS = 5 * 60_000; // "refresh" never asks the exchange more often than this
const LOAD_TIMEOUT_MS = 45_000;
const MAX_ROWS = 20_000;
export const LIST_VERSION = 2; // saved lists from an older version are downloaded again

/** A number from exchange data within [min, max], else null. */
const inRange = (v, min, max) => { const n = toNum(v); return n !== null && n >= min && n <= max ? n : null; };

const CRYPTO_SYMBOL = /^[A-Z0-9][A-Z0-9._-]{0,24}\/[A-Z0-9][A-Z0-9._-]{0,15}$/;
const STOCK_SYMBOL = /^[A-Z][A-Z0-9.]{0,9}$/;
const EURO_SYMBOL = /^[A-Z0-9][A-Z0-9-]{0,9}\.[A-Z]{2,3}$/; // a venue's stock with its exchange as the ending (etoro:ENEL.MI, etoro:1COV.DE)
const CFD_SYMBOL = /^cfd:[A-Z0-9.]{2,12}$/; // a venue's CFD market (etoro:cfd:OIL)
const STABLE = new Set(['USD', 'USDT', 'USDC', 'FDUSD', 'TUSD', 'DAI', 'USDE', 'PYUSD', 'USDP', 'BUSD']);

const timeout = (p, ms, what) => Promise.race([
  p,
  new Promise((_, rej) => { const t = setTimeout(() => rej(new Error(`no answer within ${ms / 1000} s (${what})`)), ms); t.unref?.(); }),
]);

/** Leveraged tokens (BTCUP, ETH3L, XRPBEAR...): only when the rest of the name is itself a coin on the exchange. */
export function isLeveragedToken(base, knownBases) {
  const m = /^(.+?)(UP|DOWN|BULL|BEAR|[2-5][LS])$/.exec(base);
  return !!m && m[1].length >= 2 && knownBases.has(m[1]);
}

/** ccxt markets (+ optional tickers) -> rows: spot only, never futures / swaps / options. */
export function cryptoRows(venue, markets, tickers = null, currencies = null) {
  const spot = Object.values(markets || {}).filter(m => m && (m.spot === true || m.type === 'spot') && !m.contract && !m.swap && !m.future && !m.option);
  const bases = new Set(spot.map(m => m.base));
  const rows = [];
  const seen = new Set();
  for (const m of spot) {
    const symbol = typeof m.symbol === 'string' ? m.symbol : '';
    // parseAsset upper-cases symbols, so a mixed-case symbol could not be added anyway
    if (!CRYPTO_SYMBOL.test(symbol) || seen.has(symbol)) continue;
    seen.add(symbol);
    const [base, quote] = symbol.split('/');
    const t = tickers?.[symbol];
    let volume = toNum(t?.quoteVolume);
    if (volume === null && toNum(t?.baseVolume) !== null && toNum(t?.last ?? t?.close) !== null) volume = t.baseVolume * (t.last ?? t.close);
    const name = toText(currencies?.[base]?.name, 60);
    const last = inRange(t?.last ?? t?.close, Number.MIN_VALUE, 1e12);
    rows.push({
      id: `${venue}:${symbol}`, symbol, base, quote,
      type: isLeveragedToken(base, bases) ? 'leveraged' : 'spot',
      name: name && name.toUpperCase() !== base ? name : null,
      volume24h: volume !== null && volume >= 0 ? volume : null,
      volumeUsd: null,
      active: m.active !== false,
      last,
      change24h: inRange(t?.percentage, -100, 1e5),
      high24h: last !== null ? inRange(t?.high, Number.MIN_VALUE, 1e12) : null,
      low24h: last !== null ? inRange(t?.low, Number.MIN_VALUE, 1e12) : null,
      takerFee: inRange(m.taker, 0, 0.2),
      makerFee: inRange(m.maker, -0.01, 0.2),
      minCost: inRange(m.limits?.cost?.min, Number.MIN_VALUE, 1e9),
      minAmount: inRange(m.limits?.amount?.min, Number.MIN_VALUE, 1e12),
    });
    if (rows.length >= MAX_ROWS) break;
  }
  addUsdValue(rows, tickers);
  return rows;
}

/** Rough dollar value of each row's 24 h volume, so pairs in USDT, EUR and BTC sort together. */
function addUsdValue(rows, tickers) {
  const rate = { };
  for (const q of STABLE) rate[q] = 1;
  const priceOf = (sym) => { const t = tickers?.[sym]; const p = toNum(t?.last ?? t?.close); return p && p > 0 ? p : null; };
  for (const r of rows) {
    if (rate[r.quote] !== undefined) continue;
    let p = null;
    for (const s of ['USDT', 'USD', 'USDC']) { p = priceOf(`${r.quote}/${s}`); if (p) break; }
    if (!p) for (const s of ['USDT', 'USD', 'USDC']) { const inv = priceOf(`${s}/${r.quote}`); if (inv) { p = 1 / inv; break; } }
    rate[r.quote] = p;
  }
  for (const r of rows) r.volumeUsd = r.volume24h !== null && rate[r.quote] ? r.volume24h * rate[r.quote] : null;
}

/** Most traded first (rows without a volume last, A to Z), or A to Z. */
export function sortRows(rows, by = 'volume') {
  const az = (a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0);
  return [...rows].sort(by === 'az' ? az : (a, b) => ((b.volumeUsd ?? -1) - (a.volumeUsd ?? -1)) || az(a, b));
}

/** The filters of the dialog (also used by tests): text, quote currency, spot only. */
export function filterRows(rows, { q = '', quote = '', spotOnly = true } = {}) {
  const t = String(q).trim().toUpperCase();
  return rows.filter(r =>
    (!spotOnly || (r.active && r.type !== 'leveraged'))
    && (!quote || r.quote === quote)
    && (!t || r.symbol.includes(t) || r.base?.includes(t) || (r.name || '').toUpperCase().includes(t)));
}

/** Quote currencies the list offers, most pairs first. */
export function quotesOf(rows) {
  const n = new Map();
  for (const r of rows) if (r.quote) n.set(r.quote, (n.get(r.quote) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([quote, count]) => ({ quote, count }));
}

/** Mark the rows already in the watchlist. */
export const markAdded = (rows, ids) => { const s = new Set(ids); return rows.map(r => ({ ...r, added: s.has(r.id) })); };

// ---------- loaders ----------

/** Public ccxt instance: no keys at all, so private endpoints cannot be reached. */
export function publicExchange(venue) {
  if (!ccxt.exchanges.includes(venue)) throw new Error(`Unknown exchange "${venue}"`);
  const ex = new ccxt[venue]({ enableRateLimit: true, timeout: 15_000, options: { defaultType: 'spot' } });
  return ex;
}

/** Exchanges whose `fetchTickers` returns every pair in one cheap public call. */
const CHEAP_TICKERS = new Set(['binance', 'bybit', 'okx', 'kraken', 'coinbase', 'kucoin', 'bitget', 'gate', 'mexc', 'htx', 'bitstamp', 'cryptocom']);

export function cryptoLoader(venue, { make = publicExchange, timeoutMs = LOAD_TIMEOUT_MS } = {}) {
  return async () => {
    const ex = make(venue);
    const markets = await timeout(ex.loadMarkets(), timeoutMs, 'market list');
    let tickers = null;
    if (ex.has?.fetchTickers === true && CHEAP_TICKERS.has(venue)) {
      try { tickers = await timeout(ex.fetchTickers(), timeoutMs, 'prices'); } catch (err) { logger.warn(`[markets] ${venue}: no 24 h volumes (${explainError(err.message)})`); }
    }
    const assets = cryptoRows(venue, markets, tickers, ex.currencies);
    return { assets, volume: assets.some(r => r.volume24h !== null) };
  };
}

/** Alpaca: active, tradable US stocks (read-only assets endpoint, the configured Alpaca keys). */
export function alpacaLoader({ fetchFn = (...a) => fetch(...a), keys = () => config.stocks } = {}) {
  return async () => {
    const { apiKey, secret, paper } = keys();
    if (!apiKey || !secret) {
      const err = new Error('The stock list comes from Alpaca and needs ALPACA_API_KEY and ALPACA_SECRET_KEY (Configuration on the Settings tab, or .env). You can still type a ticker yourself.');
      err.plain = true;
      throw err;
    }
    const base = paper ? 'https://paper-api.alpaca.markets' : 'https://api.alpaca.markets';
    const res = await fetchWithTimeout(fetchFn, `${base}/v2/assets?status=active&asset_class=us_equity`, { headers: { 'APCA-API-KEY-ID': apiKey, 'APCA-API-SECRET-KEY': secret, Accept: 'application/json' } }, 30_000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (!Array.isArray(body)) throw new Error('unexpected answer');
    const seen = new Set();
    const assets = [];
    for (const a of body) {
      const symbol = typeof a?.symbol === 'string' ? a.symbol : '';
      // OTC stocks have no prices on Alpaca's IEX / SIP feeds
      if (!STOCK_SYMBOL.test(symbol) || seen.has(symbol) || a.tradable !== true || a.status !== 'active' || a.exchange === 'OTC') continue;
      seen.add(symbol);
      assets.push({ id: `alpaca:${symbol}`, symbol, base: symbol, quote: 'USD', type: 'stock', name: toText(a.name, 80) || null, exchange: toText(a.exchange, 12) || null, fractionable: a.fractionable === true, volume24h: null, volumeUsd: null, active: true });
      if (assets.length >= MAX_ROWS) break;
    }
    return { assets, volume: false };
  };
}

/** OANDA needs the account for its full list: a short list of common pairs instead. */
const CURRENCY_NAMES = { EUR: 'Euro', USD: 'US dollar', GBP: 'British pound', JPY: 'Japanese yen', CHF: 'Swiss franc', AUD: 'Australian dollar', CAD: 'Canadian dollar', NZD: 'New Zealand dollar', SEK: 'Swedish krona', NOK: 'Norwegian krone', MXN: 'Mexican peso', SGD: 'Singapore dollar', ZAR: 'South African rand' };
export const FOREX_PAIRS = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 'AUD/USD', 'USD/CAD', 'NZD/USD', 'EUR/GBP', 'EUR/JPY', 'EUR/CHF', 'GBP/JPY', 'AUD/JPY', 'EUR/AUD', 'EUR/CAD', 'GBP/CHF', 'CAD/JPY', 'AUD/NZD', 'USD/SEK', 'USD/NOK', 'USD/MXN', 'USD/SGD', 'USD/ZAR'];
export const forexLoader = () => async () => ({
  assets: FOREX_PAIRS.map(s => { const [base, quote] = s.split('/'); return { id: `oanda:${s}`, symbol: s, base, quote, type: 'forex', name: `${CURRENCY_NAMES[base]} / ${CURRENCY_NAMES[quote]}`, volume24h: null, volumeUsd: null, active: true }; }),
  volume: false,
  curated: true,
  note: 'A short list of common pairs. OANDA offers more: type any other pair yourself.',
});

// ---------- cache ----------

export class MarketCatalog {
  /**
   * @param loaders  exchange -> () => Promise<{ assets, volume, note?, curated? }>
   * @param dir      folder for the disk copy (null: memory only)
   * @param staleBefore  a disk copy saved before this time is downloaded again at the first request
   *                     (the server passes its start time: lists are refreshed at startup); shown only if that fails
   */
  constructor({ loaders = {}, now = () => Date.now(), ttlMs = TTL_MS, errorTtlMs = ERROR_TTL_MS, dir = null, staleBefore = 0 } = {}) {
    this.loaders = loaders;
    this.now = now;
    this.ttl = ttlMs;
    this.errorTtl = errorTtlMs;
    this.dir = dir;
    this.staleBefore = staleBefore;
    this.mem = new Map();      // exchange -> { at, data }
    this.failed = new Map();   // exchange -> { at, error }
    this.inflight = new Map(); // exchange -> Promise
  }

  has(exchange) { return Object.hasOwn(this.loaders, exchange); }

  /** Forget a remembered failure and the copy in memory (keys changed): the next request downloads again. */
  forget(exchange) {
    this.failed.delete(exchange);
    const hit = this.mem.get(exchange);
    if (hit) this.mem.set(exchange, { ...hit, at: -Infinity }); // kept only as the fallback if the download fails
  }

  #file(exchange) { return this.dir && /^[a-z0-9]+$/.test(exchange) ? path.join(this.dir, `${exchange}.json`) : null; }

  #fromDisk(exchange) {
    const f = this.#file(exchange);
    if (!f) return null;
    try {
      const c = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (c?.v !== LIST_VERSION || !Number.isFinite(c?.updatedAt) || !Array.isArray(c?.assets)) return null;
      // the file is ours, but it is checked like exchange data
      const assets = c.assets.filter(r => r && typeof r.id === 'string' && r.id === `${exchange}:${r.symbol}` && (CRYPTO_SYMBOL.test(r.symbol) || STOCK_SYMBOL.test(r.symbol) || EURO_SYMBOL.test(r.symbol) || CFD_SYMBOL.test(r.symbol)));
      return { at: c.updatedAt < this.staleBefore ? -Infinity : c.updatedAt, data: { ...c, assets } };
    } catch { return null; }
  }

  #toDisk(exchange, data) {
    const f = this.#file(exchange);
    if (!f) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(`${f}.tmp`, JSON.stringify({ ...data, v: LIST_VERSION }));
      fs.renameSync(`${f}.tmp`, f);
    } catch (err) { logger.warn(`[markets] could not save the ${exchange} list: ${err.message}`); }
  }

  /** { exchange, updatedAt, assets, volume, note?, stale? } or throws an Error with a plain-language message. */
  async list(exchange, { refresh = false } = {}) {
    if (!this.has(exchange)) throw Object.assign(new Error(`No list of assets for "${exchange}"`), { status: 404 });
    const now = this.now();
    let hit = this.mem.get(exchange);
    if (!hit) { hit = this.#fromDisk(exchange); if (hit) this.mem.set(exchange, hit); }
    if (hit && now - hit.at < (refresh ? Math.min(MIN_REFRESH_MS, this.ttl) : this.ttl)) return hit.data;
    const f = this.failed.get(exchange);
    if (f && now - f.at < (refresh ? Math.min(10_000, this.errorTtl) : this.errorTtl)) return this.#orStale(hit, f.error);
    if (!this.inflight.has(exchange)) {
      const job = (async () => {
        try {
          const out = await this.loaders[exchange]();
          const data = { exchange, updatedAt: this.now(), ...out };
          this.mem.set(exchange, { at: data.updatedAt, data });
          this.failed.delete(exchange);
          this.#toDisk(exchange, data);
          return data;
        } catch (err) {
          const error = err.plain ? err.message : plainError(exchange, err);
          this.failed.set(exchange, { at: this.now(), error });
          throw new Error(error);
        } finally {
          this.inflight.delete(exchange);
        }
      })();
      this.inflight.set(exchange, job);
    }
    try {
      return await this.inflight.get(exchange);
    } catch (err) {
      return this.#orStale(hit, err.message);
    }
  }

  // an older list beats no list: shown with the reason it could not be refreshed
  #orStale(hit, error) {
    if (hit) return { ...hit.data, stale: true, message: error };
    throw new Error(error);
  }
}

const VENUE_NAMES = { binance: 'Binance', bybit: 'Bybit', okx: 'OKX', kraken: 'Kraken', coinbase: 'Coinbase', kucoin: 'KuCoin', bitget: 'Bitget', gate: 'Gate', alpaca: 'Alpaca', oanda: 'OANDA' };

/** "Could not load the list from Binance: it refuses connections from where you are (blocked in your country or region)". */
export function plainError(exchange, err) {
  const raw = String(err?.message || err || 'unknown error');
  const name = VENUE_NAMES[exchange] || exchange;
  let reason;
  if (/\b451\b|restricted location|not available in your (country|region)|unavailable for legal reasons|geo-?block/i.test(raw)) {
    reason = 'it refuses connections from where you are (blocked in your country or region)';
  } else {
    const e = explainError(raw) || raw;
    reason = e.charAt(0).toLowerCase() + e.slice(1);
  }
  return `Could not load the list from ${name}: ${reason}.`;
}
