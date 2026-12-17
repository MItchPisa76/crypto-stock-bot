/**
 * Candle history for the strategy comparison, the filter test and the bias study (bias-study plugin): the saved
 * copy in data/candles (downloaded again when stale), made-up prices in demo mode. Read only towards the exchange.
 */
import fs from 'fs';
import config from '../config.js';
import { getAssetParams } from '../assets.js';
import { cachePath, loadCandles, saveCandles, downloadHistory, cleanCandles } from './data.js';
import { DemoMarket } from '../feeds/demoFeed.js';
import { timeframeToMs } from '../utils/time.js';

export const MAX_COMPARE_CANDLES = 20_000;
/**
 * Candles for a comparison: the cached history (downloaded when stale), at most MAX_COMPARE_CANDLES.
 * The asset's own candle size, at least `minTimeframe`; `timeframe` asks for one size whatever the asset uses.
 */
export async function compareCandles(asset, days, warnings, minTimeframe = null, { timeframe: wanted = null } = {}) {
  const params = getAssetParams(asset);
  const timeframe = wanted || (minTimeframe && timeframeToMs(minTimeframe) > timeframeToMs(params.timeframe) ? minTimeframe : params.timeframe);
  const tf = timeframeToMs(timeframe);
  const since = Date.now() - days * 86_400_000;
  let candles;
  if (config.demo) {
    candles = new DemoMarket(asset).history(Math.min(MAX_COMPARE_CANDLES + 1, Math.ceil((days * 86_400_000) / tf)), timeframe);
    warnings.push('Demo mode: this uses made-up prices, so the result says nothing about real markets.');
  } else {
    const file = cachePath(asset, timeframe);
    candles = fs.existsSync(file) ? loadCandles(file) : [];
    if (!candles.length || candles[0].timestamp > since + 7 * 86_400_000 || candles[candles.length - 1].timestamp < Date.now() - 3 * tf) {
      if (asset.venue === 'binance' && config.crypto.testnet) warnings.push('Prices come from the Binance testnet, which can differ from the real market. For real Binance history run: npm run compare -- --asset ' + asset.id);
      candles = await downloadHistory(asset, timeframe, since, { maxPages: Math.ceil(MAX_COMPARE_CANDLES / 1000) + 1 });
      if (candles.length) saveCandles(file, candles);
    }
    candles = cleanCandles(candles).filter(c => c.timestamp >= since);
  }
  if (candles.length > MAX_COMPARE_CANDLES) {
    candles = candles.slice(-MAX_COMPARE_CANDLES);
    warnings.push(`Only the latest ${MAX_COMPARE_CANDLES.toLocaleString('en-US')} candles were used. Pick larger candles to test a longer period.`);
  }
  if (candles.length < 200) throw new Error(`Only ${candles.length} candles of history: need at least 200. Pick a longer period or smaller candles.`);
  return { candles, params, timeframe, tf };
}
