import config from '../config.js';
import logger from '../logger.js';
import { learnFee } from '../fees.js';

const HOSTS = {
  practice: 'https://api-fxpractice.oanda.com',
  live: 'https://api-fxtrade.oanda.com',
};
const GRANULARITY = { '1m': 'M1', '2m': 'M2', '5m': 'M5', '15m': 'M15', '30m': 'M30', '1h': 'H1', '2h': 'H2', '4h': 'H4', '8h': 'H8', '1d': 'D' };
const MAX_COUNT = 5000; // OANDA's limit per request

export function toGranularity(tf) {
  const g = GRANULARITY[tf];
  if (!g) throw new Error(`Unsupported forex timeframe "${tf}" (use ${Object.keys(GRANULARITY).join(', ')})`);
  return g;
}

/** "EUR/USD" -> "EUR_USD" */
export const toInstrument = (symbol) => symbol.replace('/', '_');

/**
 * OANDA candles -> bot candles (mid prices, oldest first). Also returns the latest bid/ask spread
 * as a fraction of the mid price, which is what a forex trade really costs (no commission).
 */
export function parseCandles(body) {
  const candles = [];
  let spreadPct = null;
  for (const c of body?.candles || []) {
    const m = c.mid;
    if (!m) continue;
    candles.push({
      timestamp: Date.parse(c.time),
      open: Number(m.o), high: Number(m.h), low: Number(m.l), close: Number(m.c),
      volume: c.volume ?? 0,
    });
    if (c.bid && c.ask) {
      const bid = Number(c.bid.c);
      const ask = Number(c.ask.c);
      if (bid > 0 && ask >= bid) spreadPct = (ask - bid) / ((ask + bid) / 2);
    }
  }
  return { candles, spreadPct };
}

/**
 * Forex weekend: the market closes Friday 17:00 New York time and reopens Sunday 17:00.
 * (Holidays such as Christmas are not modelled; the feed then simply sees no new candles.)
 */
export function forexMarketOpen(now = Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23',
  }).formatToParts(new Date(now)).map(p => [p.type, p.value]));
  const hour = Number(parts.hour);
  if (parts.weekday === 'Sat') return false;
  if (parts.weekday === 'Fri') return hour < 17;
  if (parts.weekday === 'Sun') return hour >= 17;
  return true;
}

/** OANDA v20 REST market data (a free practice account token is enough). */
class ForexExchange {
  #headers() {
    if (!config.forex.token) throw new Error('OANDA token missing: set OANDA_API_TOKEN in .env (a free practice account works)');
    return { Authorization: `Bearer ${config.forex.token}`, 'Accept-Datetime-Format': 'RFC3339' };
  }

  /** Last `limit` candles (oldest first); `since` (ms) fetches only newer candles. Includes the forming candle. */
  async fetchCandles(symbol, timeframe = '5m', { limit = 150, since } = {}) {
    const host = HOSTS[config.forex.env] || HOSTS.practice;
    const params = new URLSearchParams({ granularity: toGranularity(timeframe), price: 'MBA', count: String(Math.min(Math.max(1, limit), MAX_COUNT)) });
    if (since) params.set('from', new Date(since).toISOString());
    const url = `${host}/v3/instruments/${toInstrument(symbol)}/candles?${params}`;
    try {
      const res = await fetch(url, { headers: this.#headers() });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.errorMessage || `HTTP ${res.status}`);
      const { candles, spreadPct } = parseCandles(body);
      if (spreadPct !== null) learnFee(`oanda:${symbol}`, spreadPct / 2); // each fill pays half the spread
      return candles;
    } catch (err) {
      logger.error(`[oanda] failed to fetch candles ${symbol}: ${err.message}`);
      throw err;
    }
  }
}

export default new ForexExchange();
