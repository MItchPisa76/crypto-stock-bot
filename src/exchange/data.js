import { getCryptoExchange } from './crypto.js';
import stocksExchange from './stocks.js';
import forexExchange from './forex.js';
import { timeframeToMs } from '../utils/time.js';
import { getVenue } from '../brokers/index.js';

/**
 * Closed candles (oldest first) for any asset: crypto, stock or forex.
 * The candle that is still forming is dropped unless `includeForming` is set (used for live prices).
 */
export async function fetchClosedCandles(asset, timeframe, { limit = 150, since, includeForming = false } = {}) {
  const broker = getVenue(asset.venue);
  const candles = broker
    ? await broker.candles(asset, timeframe, { limit, since })
    : asset.type === 'stock'
    ? await stocksExchange.fetchBars(asset.symbol, timeframe, { limit, since })
    : asset.type === 'forex'
      ? await forexExchange.fetchCandles(asset.symbol, timeframe, { limit, since })
      : await getCryptoExchange(asset.venue).fetchOHLCV(asset.symbol, timeframe, limit, since);

  if (includeForming) return candles;
  const tfMs = timeframeToMs(timeframe);
  const now = Date.now();
  return candles.filter(c => c.timestamp + tfMs <= now);
}
