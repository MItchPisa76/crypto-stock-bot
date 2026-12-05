import { CryptoWebSocket } from '../exchange/cryptoWs.js';
import { PollingFeed } from './pollingFeed.js';

/**
 * Binance gets a real-time WebSocket; every other venue (and stocks) is polled.
 * The returned object always has: onKline, onReconnect, clearCallbacks, start, stop,
 * getHealth, forceReconnect, ping, setLastTs.
 */
export function createFeed(asset, timeframe) {
  if (asset.type === 'crypto' && asset.venue === 'binance') {
    const ws = new CryptoWebSocket(asset.symbol, timeframe);
    ws.symbolName = asset.id;
    ws.setLastTs = (ts) => { ws.lastCandleTs = Math.max(ws.lastCandleTs, ts || 0); };
    return ws;
  }
  return new PollingFeed(asset, timeframe);
}
