import { Alpaca } from '@alpacahq/alpaca-trade-api';
import config from '../config.js';
import logger from '../logger.js';
import { timeframeToMs } from '../utils/time.js';

function toAlpacaTimeframe(tf) {
  const m = /^(\d+)([mhd])$/.exec(tf);
  if (!m) throw new Error(`Unsupported stock timeframe "${tf}" (use e.g. 5m, 15m, 1h, 1d)`);
  return `${m[1]}${{ m: 'Min', h: 'Hour', d: 'Day' }[m[2]]}`;
}

/** The library gives clock times as Dates; the bot keeps them as text, as before. */
function isoText(v) {
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString() : null;
  return v ?? null;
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
        secret: config.stocks.secret,
        paper: config.stocks.paper, // passed always: the library's default is paper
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
    const start = new Date(since ? since : Date.now() - lookbackMs);

    try {
      // the library walks every page and gives bars as { timestamp: Date, open, high, low, close, volume }
      const bars = await this.#alpaca().marketData.getStockBarsFor(symbol, {
        start,
        timeframe: toAlpacaTimeframe(timeframe),
        feed: config.stocks.feed,
        adjustment: 'split',
      });
      const out = bars.map((bar) => ({
        timestamp: new Date(bar.timestamp).getTime(),
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      }));
      return out.slice(-limit);
    } catch (err) {
      logger.error(`[alpaca] failed to fetch bars ${symbol}: ${err.message}`);
      throw err;
    }
  }

  /**
   * The best bid and ask over all US exchanges: { SYMBOL: { bid, ask, delayed } }. Without the paid plan they are
   * 15 minutes late (feed delayed_sip), still right for the usual spread; IEX's own bid and ask are far too wide to use.
   */
  async fetchQuotes(symbols) {
    const paid = config.stocks.feed === 'sip';
    const body = await this.#alpaca().marketData.stocks.stockLatestQuotes({ symbols: symbols.join(','), feed: paid ? 'sip' : 'delayed_sip' });
    return Object.fromEntries(Object.entries(body?.quotes || {}).map(([s, q]) => [s, { bid: q.bp, ask: q.ap, delayed: paid ? 0 : 15 }]));
  }

  /** Forget the client so new keys (Configuration, on the Settings tab) are used on the next call. */
  reset() {
    this.client = null;
    this.clockCache = null;
  }

  /** { isOpen, nextOpen, nextClose } - cached for 60 s. */
  async getClock() {
    const now = Date.now();
    if (this.clockCache && now - this.clockCache.at < 60_000) return this.clockCache.value;
    const c = await this.#alpaca().trading.clock.legacyClock();
    const value = { isOpen: !!c.isOpen, nextOpen: isoText(c.nextOpen), nextClose: isoText(c.nextClose) };
    this.clockCache = { at: now, value };
    return value;
  }
}

export default new StocksExchange();
