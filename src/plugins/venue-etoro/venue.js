import { TtlCache, sleep } from '../../brokers/util.js';
import { marketState } from '../../calendar/exchanges.js';
import { forexMarketOpen } from '../../exchange/forex.js';
import { EtoroClient, KEYS } from './client.js';
import { hoursCalendar } from './euroMarkets.js';
import { INTERVALS, cfdMarket, parseEtoro } from './ids.js';
import { readCandles, readRates, readSearch } from './replies.js';
import { DemoChecks } from './demoChecks.js';
import { loadList } from './list.js';

/**
 * The eToro venue: prices, search and the market clock for etoro:AAPL, etoro:ENEL.MI, etoro:BTC/USD and the CFD markets (etoro:cfd:SPX500).
 * Real orders are in broker.js (added by liveBroker); the Configuration card is in card.js.
 *
 * Prices come from the demo key pair when it is there, else from the real one (both read the same market data).
 * US stocks follow the NYSE calendar (src/calendar/exchanges.js, holidays included), stocks in euro their own (euroMarkets.js); crypto never closes; CFD markets
 * are taken as open Sunday 17:00 to Friday 17:00 New York (eToro's daily breaks and holidays are not modelled).
 */
const env = (k) => (process.env[k] || '').trim();
// eToro allows 60 reads a minute, shared by every asset: the client paces reads ~1 s apart, so with n eToro
// assets each gets a new price about every n seconds. The short cache only saves a second read of the same candles.
const CANDLE_REFRESH_MS = 1_000;
const FX_REFRESH_MS = 5 * 60_000; // one euro/dollar rate for all the assets that need it
const CONVERSION_FEE = 0.0075; // eToro's published 0.75% when an asset is not in the account's currency
const EURO_PAPER_ONLY = 'eToro stocks in euro are for paper trading only: the bot sends eToro its orders in dollars.';
const SEARCH_FIELDS = 'instrumentId,internalSymbolFull,displayname';

export class EtoroVenue {
  constructor({ fetchFn, now = () => Date.now(), wait = sleep, requestId, makeBroker = null, checks = new DemoChecks({ file: null }) } = {}) {
    this.id = 'etoro';
    this.name = 'eToro';
    this.type = 'stock';
    this.syntax = 'etoro:AAPL, etoro:ENEL.MI, etoro:AMZN.EUR, etoro:BTC/USD or etoro:cfd:SPX500';
    this.note = 'US stocks and ETFs, European stocks in euro written as ENEL.MI or SAP.DE (Amazon in euro is AMZN.EUR; paper only), crypto written as BTC/USD, and CFD markets in dollars written as cfd:SPX500, cfd:GOLD or cfd:EURUSD (real money only with LIVE_CFD=true). Prices come from the eToro public API with your demo keys.';
    this.warning = 'eToro: the bot was built from eToro\'s public API documentation, and some answers could not be checked. Real money stays locked until a Test connection on the demo keys and one full demo trade have worked.';
    this.confirmText = 'ETORO REAL MONEY';
    this.liveCfd = true; // real CFDs and shorts through broker.js, behind the core's LIVE_CFD lock and the demo checks
    this.refreshFloorMs = 1_000; // one read a second, shared by the eToro assets (client.js paces them)
    this.presets = ['AAPL', 'SPY', 'AMZN.EUR', 'ENEL.MI', 'BTC/USD', 'ETH/USD'];
    this.demo = {
      currency: 'USD',
      search: [
        { spec: 'etoro:AAPL', symbol: 'AAPL', exchange: '', currency: 'USD', name: 'Apple (demo)' },
        { spec: 'etoro:AMZN.EUR', symbol: 'AMZN.EUR', exchange: 'XETR', currency: 'EUR', name: 'Amazon in euro (demo)' },
        { spec: 'etoro:BTC/USD', symbol: 'BTC/USD', exchange: '', currency: 'USD', name: 'Bitcoin (demo)' },
      ],
      // the add dialog's list in demo mode (made up, no keys or network)
      list: [
        ['AAPL', 'Apple (demo)', 'stock'], ['MSFT', 'Microsoft (demo)', 'stock'], ['NVDA', 'NVIDIA (demo)', 'stock'], ['SPY', 'SPDR S&P 500 ETF (demo)', 'stock'],
        ['AMZN.EUR', 'Amazon in euro (demo)', 'stock'], ['ENEL.MI', 'Enel (demo)', 'stock'], ['SAP.DE', 'SAP (demo)', 'stock'],
        ['BTC/USD', 'Bitcoin (demo)', 'crypto'], ['ETH/USD', 'Ethereum (demo)', 'crypto'],
        ['cfd:SPX500', 'US 500 index (demo)', 'cfd', 'index'], ['cfd:GOLD', 'Gold (demo)', 'cfd', 'commodity'], ['cfd:OIL', 'Crude oil, WTI (demo)', 'cfd', 'commodity'], ['cfd:EURUSD', 'EUR/USD (demo)', 'cfd', 'forex'],
      ].map(([symbol, name, type, market]) => ({ id: `etoro:${symbol}`, symbol, base: symbol.replace(/^cfd:/, '').split('/')[0], quote: parseEtoro(symbol).currency, type, ...(market ? { market } : {}), name, exchange: null, volume24h: null, volumeUsd: null, active: true })),
    };
    Object.assign(this, { fetchFn, now, wait, requestId, makeBroker, checks });
    this.clients = {};
    this.instruments = new TtlCache(12 * 3_600_000, now);
    this.fx = new TtlCache(FX_REFRESH_MS, now);
    this.bars = new Map();
    this.listed = new Map(); // symbol (AAPL, BTC/USD) -> { instrumentId, name } from the last full list
  }

  client(account) {
    return (this.clients[account] ||= new EtoroClient({ account, now: this.now, wait: this.wait, ...(this.fetchFn ? { fetchFn: this.fetchFn } : {}), ...(this.requestId ? { requestId: this.requestId } : {}) }));
  }

  dataClient() {
    if (this.client('demo').hasKeys()) return this.client('demo');
    if (this.client('real').hasKeys()) return this.client('real');
    throw new Error('Add the eToro demo API key and user key in the Configuration section of the Settings tab first');
  }

  parse(rest) {
    const { etoroSymbol, ...p } = parseEtoro(rest);
    return p;
  }

  /** etoro:AAPL -> { instrumentId, symbol, name, type } (looked up once, kept 12 hours). */
  async resolve(assetOrKey, client = null) {
    const key = typeof assetOrKey === 'string' ? assetOrKey : assetOrKey.id.slice(assetOrKey.venue.length + 1);
    const p = parseEtoro(key);
    return this.instruments.wrap(p.key, async () => {
      const found = this.listed.get(p.symbol) || await this.#lookUp(p.etoroSymbol, client || this.dataClient());
      if (!found) throw new Error(`eToro does not know ${p.etoroSymbol}`);
      return { instrumentId: found.instrumentId, symbol: p.symbol, etoroSymbol: p.etoroSymbol, name: found.name, type: p.type };
    });
  }

  /** The search by symbol, then the v2 instruments route by symbol (the search index misses some instruments). */
  async #lookUp(etoroSymbol, client) {
    const exact = (body) => readSearch(body).find(r => r.symbol === etoroSymbol.toUpperCase()) || null; // answers are read in capitals
    const hit = exact(await client.get('/api/v1/market-data/search', { internalSymbolFull: etoroSymbol, fields: SEARCH_FIELDS, pageSize: 5 }));
    if (hit) return hit;
    try {
      return exact(await client.get('/api/v2/market-data/instruments', { symbols: etoroSymbol }));
    } catch {
      return null; // an older account or deployment without this route: "does not know" as before
    }
  }

  async instrument(asset) {
    const d = await this.resolve(asset);
    const p = parseEtoro(d.symbol);
    return { currency: p.currency, name: d.name, exchange: p.exchange, instrumentId: d.instrumentId };
  }

  async candles(asset, tf, { limit = 150 } = {}) {
    const interval = INTERVALS[tf];
    if (!interval) throw new Error(`eToro candle sizes: ${Object.keys(INTERVALS).join(', ')}`);
    const want = Math.min(1000, Math.max(1, limit));
    const key = `${asset.id}|${tf}`;
    const hit = this.bars.get(key);
    if (hit && this.now() - hit.at < CANDLE_REFRESH_MS && hit.asked >= want) return hit.candles.slice(-limit);
    const d = await this.resolve(asset);
    let body;
    try {
      body = await this.dataClient().get(`/api/v1/market-data/instruments/${d.instrumentId}/history/candles/desc/${interval}/${want}`);
    } catch (err) {
      if (err.status === 400 && tf !== '1d') throw new Error(`eToro refused ${tf} candles (only daily candles are documented): use 1d for this asset`);
      throw err;
    }
    const candles = readCandles(body, d.instrumentId);
    this.bars.set(key, { at: this.now(), candles, asked: want });
    return candles.slice(-limit);
  }

  /** The bid and ask of these assets, in one read (up to 100 at a time): Map(id -> { bid, ask }). */
  async quotes(assets) {
    const byInstrument = new Map();
    for (const a of assets.slice(0, 100)) byInstrument.set((await this.resolve(a)).instrumentId, a.id);
    const rates = readRates(await this.dataClient().get('/api/v1/market-data/instruments/rates', { instrumentIds: [...byInstrument.keys()].join(',') }));
    return new Map([...rates].filter(([n, q]) => byInstrument.has(n) && q.bid && q.ask).map(([n, q]) => [byInstrument.get(n), { bid: q.bid, ask: q.ask }]));
  }

  /** eToro quotes its own prices: close to the exchange's, not the same (src/quotes/source.js). */
  priceSource() {
    return { kind: 'broker', text: 'eToro\'s own prices, real time', note: 'What eToro\'s customers trade at. They follow the exchange but are not its official prices.' };
  }

  async clock(asset) {
    if (asset?.type === 'crypto') return { isOpen: true, nextOpen: null };
    if (asset?.type === 'cfd') return { isOpen: forexMarketOpen(this.now()), nextOpen: null };
    const s = marketState(asset?.exchange ? hoursCalendar(asset.exchange) : 'XNYS', this.now());
    return { isOpen: s.open, nextOpen: s.open ? null : s.opensAt };
  }

  /** Name or ticker search. "BTC/USD" (or any X/USD) looks up the coin and offers its crypto id; a known CFD symbol gets its cfd: id. */
  async search(text) {
    const t = String(text).trim();
    const coin = /^([A-Za-z0-9]{2,10})\s*\/\s*USD$/i.exec(t);
    const body = await this.dataClient().get('/api/v1/market-data/search', coin
      ? { internalSymbolFull: coin[1].toUpperCase(), fields: SEARCH_FIELDS, pageSize: 5 }
      : { searchText: t, fields: SEARCH_FIELDS, pageSize: 20 });
    return readSearch(body)
      .map(r => {
        const id = coin ? `${r.symbol}/USD` : cfdMarket(r.symbol) ? `cfd:${r.symbol}` : r.symbol;
        try {
          const p = parseEtoro(id);
          return { spec: `etoro:${id}`, symbol: id, exchange: p.exchange || '', currency: p.currency, name: r.name };
        } catch { return null; } // another exchange or currency: cannot be added
      })
      .filter(Boolean);
  }

  /** The full list for the add dialog (list.js); the core keeps it about an hour. */
  async marketList() {
    let client;
    try { client = this.dataClient(); } catch (err) { throw Object.assign(new Error(`${err.message}. You can still search by name or type the id yourself.`), { plain: true }); }
    const out = await loadList(client);
    // the list knows each asset's eToro id: adding one from it then needs no lookup (the search misses some)
    for (const r of out.assets) if (Number.isInteger(r.instrumentId)) this.listed.set(r.symbol, { instrumentId: r.instrumentId, name: r.name });
    return out;
  }

  /** Rate between euro and dollars from eToro's own EURUSD price: the paper account needs it for assets in the other currency. */
  async fxRate(from, to) {
    if (![from, to].every(c => c === 'EUR' || c === 'USD')) return null;
    if (from === to) return 1;
    const dollarsPerEuro = await this.fx.wrap('EURUSD', async () => {
      const { instrumentId } = await this.resolve('cfd:EURUSD');
      const rate = readRates(await this.dataClient().get('/api/v1/market-data/instruments/rates', { instrumentIds: instrumentId })).get(instrumentId);
      if (!rate) throw new Error('eToro sent no EURUSD price');
      return rate.price;
    });
    return from === 'EUR' ? dollarsPerEuro : 1 / dollarsPerEuro;
  }

  /**
   * Paper fees (an estimate, from eToro's published fees): 1 $ on each buy and each sell of a stock (eToro says 1 or 2 $ by
   * country and exchange: ETORO_STOCK_COMMISSION; ETFs pay none, but the bot cannot tell an ETF by its ticker), 1% each way
   * on crypto, no commission on CFDs (their overnight fees are not counted). The spread comes on top (quotes).
   * An asset that is not in the paper account's currency also pays eToro's conversion fee (fxPct; the core leaves it out
   * when the buy is paid from a cash in the asset's own currency). A stock in euro: the 1 $ is counted as 1 euro.
   * ETORO_FEE_PCT replaces all of them.
   */
  fees(asset) {
    const set = env('ETORO_FEE_PCT');
    if (set) {
      const n = Number(set);
      if (Number.isFinite(n) && n >= 0 && n < 0.1) return { pct: n, commission: null, fxPct: 0, source: 'config' };
    }
    if (asset?.type === 'stock') {
      const n = env('ETORO_STOCK_COMMISSION') === '' ? 1 : Number(env('ETORO_STOCK_COMMISSION'));
      const min = Number.isFinite(n) && n >= 0 && n < 100 ? n : 1;
      return { pct: 0, commission: min > 0 ? { min } : null, fxPct: CONVERSION_FEE, source: env('ETORO_STOCK_COMMISSION') ? 'config' : 'estimate' };
    }
    return { pct: asset?.type === 'crypto' ? 0.01 : 0, commission: null, fxPct: CONVERSION_FEE, source: 'estimate' };
  }

  liveKeys(sandbox) {
    const k = KEYS[sandbox ? 'demo' : 'real'];
    const missing = [k.api, k.user].filter(n => !env(n));
    return { ok: !missing.length, missing, names: { key: k.api, secret: k.user } };
  }

  /**
   * The core asks this before a platform switch to real money, and with { cfd: true } before real CFDs and shorts
   * (LIVE_CFD): the demo account needs no extra check; real money needs the demo checks (demoChecks.js).
   */
  liveVeto(sandbox, what = {}) {
    if (sandbox) return null;
    return what?.cfd ? this.checks.missingCfd() : this.checks.missing();
  }

  /** The core also asks this for each asset before real money: stocks in euro stay on paper. */
  assetVeto(asset) { return asset?.currency === 'EUR' ? EURO_PAPER_ONLY : null; }

  liveBroker({ sandbox }) {
    if (!this.makeBroker) throw new Error('eToro orders are not available');
    return this.makeBroker({ venue: this, sandbox });
  }
}
