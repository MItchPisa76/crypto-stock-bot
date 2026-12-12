import Alpaca from '@alpacahq/alpaca-trade-api';
import config from '../config.js';
import logger from '../logger.js';
import { timeframeToMs } from '../utils/time.js';

function toAlpacaTimeframe(tf) {
  const m = /^(\d+)([mhd])$/.exec(tf);
  if (!m) throw new Error(`Unsupported stock timeframe "${tf}" (use e.g. 5m, 15m, 1h, 1d)`);
  return `${m[1]}${{ m: 'Min', h: 'Hour', d: 'Day' }[m[2]]}`;
}

/** Alpaca market data + market clock. The client is created lazily so the bot runs without keys. */
class StocksExchange {
  constructor() {
    this.client = null;
    this.clockCache = null;
  }

  #alpaca() {
    if (!this.client) {
      if (!config.stocks.apiKey || !config.stocks.secret) {
        throw new Error('Alpaca keys missing: set ALPACA_API_KEY and ALPACA_SECRET_KEY in .env');
      }
      this.client = new Alpaca({
        keyId: config.stocks.apiKey,
        secretKey: config.stocks.secret,
        paper: config.stocks.paper,
        feed: config.stocks.feed,
      });
      logger.info(`Alpaca connected (${config.stocks.paper ? 'PAPER' : 'LIVE'} account, ${config.stocks.feed} data feed)`);
    }
    return this.client;
  }

  /**
   * Last `limit` bars (oldest first). `since` (ms) fetches only newer bars.
   * Alpaca returns the OLDEST bars after `start`, so we fetch a window and slice the tail.
   */
  async fetchBars(symbol, timeframe = '5m', { limit = 150, since } = {}) {
    const tfMs = timeframeToMs(timeframe);
    // markets are open ~6.5h/day and closed on weekends: look back generously
    const lookbackMs = since ? Math.max(Date.now() - since, tfMs * 2) + tfMs : limit * tfMs * 3 + 4 * 86_400_000;
    const start = new Date(since ? since : Date.now() - lookbackMs).toISOString();

    try {
      const bars = this.#alpaca().getBarsV2(symbol, {
        start,
        timeframe: toAlpacaTimeframe(timeframe),
        feed: config.stocks.feed,
        adjustment: 'split',
      });
      const out = [];
      for await (const bar of bars) {
        out.push({
          timestamp: new Date(bar.Timestamp).getTime(),
          open: bar.OpenPrice,
          high: bar.HighPrice,
          low: bar.LowPrice,
          close: bar.ClosePrice,
          volume: bar.Volume,
        });
      }
      return out.slice(-limit);
    } catch (err) {
      logger.error(`[alpaca] failed to fetch bars ${symbol}: ${err.message}`);
      throw err;
    }
  }

  /** { isOpen, nextOpen, nextClose } - cached for 60 s. */
  /** Forget the client so new keys (Configuration, on the Settings tab) are used on the next call. */
  reset() {
    this.client = null;
    this.clockCache = null;
  }

  async getClock() {
    const now = Date.now();
    if (this.clockCache && now - this.clockCache.at < 60_000) return this.clockCache.value;
    const c = await this.#alpaca().getClock();
    const value = { isOpen: !!c.is_open, nextOpen: c.next_open, nextClose: c.next_close };
    this.clockCache = { at: now, value };
    return value;
  }
}

export default new StocksExchange();
