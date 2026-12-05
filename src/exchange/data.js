import { getCryptoExchange } from './crypto.js';
import stocksExchange from './stocks.js';
import { timeframeToMs } from '../utils/time.js';

/**
 * Closed candles (oldest first) for any asset, crypto or stock.
 * The candle that is still forming is always dropped.
 */
export async function fetchClosedCandles(asset, timeframe, { limit = 150, since } = {}) {
  const candles = asset.type === 'stock'
    ? await stocksExchange.fetchBars(asset.symbol, timeframe, { limit, since })
    : await getCryptoExchange(asset.venue).fetchOHLCV(asset.symbol, timeframe, limit, since);

  const tfMs = timeframeToMs(timeframe);
  const now = Date.now();
  return candles.filter(c => c.timestamp + tfMs <= now);
}
