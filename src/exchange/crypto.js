import ccxt from 'ccxt';
import config from '../config.js';
import logger from '../logger.js';
import { learnFee } from '../fees.js';

/** Any ccxt exchange (binance, bybit, okx, kraken, coinbase, kucoin, bitget, gate, ...). */
export class CryptoExchange {
  constructor(venue = config.crypto.exchange) {
    if (!ccxt.exchanges.includes(venue)) throw new Error(`Unknown exchange "${venue}"`);
    this.venue = venue;

    const keyPrefix = venue.toUpperCase();
    const isBinance = venue === 'binance';
    this.exchange = new ccxt[venue]({
      apiKey: isBinance ? config.crypto.apiKey : process.env[`${keyPrefix}_API_KEY`] || '',
      secret: isBinance ? config.crypto.secret : process.env[`${keyPrefix}_SECRET`] || '',
      enableRateLimit: true,
      // This instance only reads public candles and prices. Without these two flags ccxt's Binance
      // loadMarkets calls a private endpoint with the key, and a key Binance does not know (e.g. a
      // testnet key with BINANCE_TESTNET=false) fails every download with -2008 "Invalid Api-Key ID".
      options: { defaultType: 'spot', fetchCurrencies: false, fetchMargins: false },
    });

    // Paper trading only needs public market data, so only Binance uses its testnet.
    if (isBinance && config.crypto.testnet) {
      this.exchange.setSandboxMode(true);
      logger.info('Binance running in TESTNET / paper mode');
    }
  }

  async fetchOHLCV(symbol, timeframe = config.crypto.timeframe, limit = 100, since = undefined) {
    try {
      const ohlcv = await this.exchange.fetchOHLCV(symbol, timeframe, since, limit);
      learnFee(`${this.venue}:${symbol}`, this.exchange.markets?.[symbol]?.taker)
      return ohlcv.map(c => ({
        timestamp: c[0],
        open: c[1],
        high: c[2],
        low: c[3],
        close: c[4],
        volume: c[5],
      }));
    } catch (err) {
      logger.error(`[${this.venue}] failed to fetch OHLCV ${symbol}: ${err.message}`);
      throw err;
    }
  }

  async fetchTicker(symbol) {
    return this.exchange.fetchTicker(symbol);
  }
}

const cache = new Map();
/** One shared instance per venue. */
export function getCryptoExchange(venue = config.crypto.exchange) {
  if (!cache.has(venue)) cache.set(venue, new CryptoExchange(venue));
  return cache.get(venue);
}

// Backward compatible default export (used by the backtester).
export default new Proxy({}, {
  get: (_, prop) => {
    const ex = getCryptoExchange();
    const v = ex[prop];
    return typeof v === 'function' ? v.bind(ex) : v;
  },
});
