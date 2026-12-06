import WebSocket from 'ws';
import config from '../config.js';
import logger from '../logger.js';

/**
 * One Binance kline stream for one symbol.
 * - stop() really stops (no auto-reconnect afterwards)
 * - a single reconnect path (the 'close' handler); forceReconnect only terminates the socket
 * - unlimited reconnects with capped exponential backoff
 * - emits 'reconnect' callbacks so the caller can backfill candles missed while offline
 */
export class CryptoWebSocket {
  constructor(symbol = config.crypto.symbol, timeframe = config.crypto.timeframe) {
    this.symbolName = symbol;
    this.symbol = symbol.replace('/', '').toLowerCase();
    this.timeframe = timeframe;

    this.ws = null;
    this.klineCallbacks = [];
    this.reconnectCallbacks = [];
    this.tickCallbacks = [];
    this.refreshMs = 5000;
    this.lastTickAt = 0;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.shouldRun = false;
    this.hasConnectedBefore = false;

    this.lastMessageAt = null;
    this.lastCandleAt = null;
    this.lastCandleTs = 0;
    this.connectedAt = null;
    this.isAlive = false;
    this.lastError = null; // { message, time }
  }

  onKline(callback) {
    this.klineCallbacks.push(callback);
  }

  /** Live (still forming) candle price, at most once per refresh interval. */
  onTick(callback) {
    this.tickCallbacks.push(callback);
  }

  setRefreshMs(ms) {
    this.refreshMs = Math.max(500, ms);
  }

  onReconnect(callback) {
    this.reconnectCallbacks.push(callback);
  }

  /** Remove all listeners (used on stop so a restart does not duplicate callbacks). */
  clearCallbacks() {
    this.klineCallbacks = [];
    this.reconnectCallbacks = [];
    this.tickCallbacks = [];
  }

  getHealth() {
    return {
      symbol: this.symbolName,
      connected: this.isAlive,
      lastMessageAt: this.lastMessageAt,
      lastCandleAt: this.lastCandleAt,
      uptimeSeconds: this.connectedAt ? Math.floor((Date.now() - this.connectedAt) / 1000) : 0,
      reconnectAttempts: this.reconnectAttempts,
      kind: 'stream',
      lastError: this.lastError,
      marketClosed: false,
    };
  }

  start() {
    if (this.shouldRun) return;
    this.shouldRun = true;
    this.#open();
  }

  /** Fully stop: no more reconnects, socket closed. */
  stop() {
    this.shouldRun = false;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.removeAllListeners();
      ws.on('error', () => {}); // swallow late errors
      try { ws.terminate(); } catch { /* ignore */ }
    }
    this.isAlive = false;
  }

  #url() {
    const baseUrl = config.crypto.testnet
      ? 'wss://stream.testnet.binance.vision/ws'
      : 'wss://stream.binance.com:9443/ws';
    return `${baseUrl}/${this.symbol}@kline_${this.timeframe}`;
  }

  #open() {
    if (!this.shouldRun) return;
    const url = this.#url();
    logger.info(`[WS ${this.symbolName}] connecting: ${url}`);

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.on('open', () => {
      this.isAlive = true;
      this.lastError = null;
      this.connectedAt = Date.now();
      this.lastMessageAt = Date.now();
      this.reconnectAttempts = 0;
      logger.info(`[WS ${this.symbolName}] connected`);
      if (this.hasConnectedBefore) {
        this.reconnectCallbacks.forEach(cb => {
          try { cb(); } catch (err) { logger.error(`reconnect callback error: ${err.message}`); }
        });
      }
      this.hasConnectedBefore = true;
    });

    ws.on('message', (data) => {
      this.lastMessageAt = Date.now();
      this.isAlive = true;
      try {
        const k = JSON.parse(data.toString()).k;
        if (k && !k.x) {
          const now = Date.now();
          if (now - this.lastTickAt >= this.refreshMs) {
            this.lastTickAt = now;
            const price = parseFloat(k.c);
            this.tickCallbacks.forEach(cb => { try { cb(price, now); } catch (err) { logger.error(`[WS ${this.symbolName}] tick callback error: ${err.message}`); } });
          }
        }
        if (k && k.x && k.t > this.lastCandleTs) {
          this.lastCandleTs = k.t;
          this.lastCandleAt = Date.now();
          const candle = {
            timestamp: k.t,
            open: parseFloat(k.o),
            high: parseFloat(k.h),
            low: parseFloat(k.l),
            close: parseFloat(k.c),
            volume: parseFloat(k.v),
            closed: true,
          };
          this.klineCallbacks.forEach(cb => {
            try { cb(candle, {}); } catch (err) {
              logger.error(`[WS ${this.symbolName}] kline callback error: ${err.message}`);
            }
          });
        }
      } catch (err) {
        logger.error(`[WS ${this.symbolName}] message parse error: ${err.message}`);
      }
    });

    ws.on('close', () => {
      this.isAlive = false;
      if (this.ws === ws) this.ws = null;
      if (!this.shouldRun) return;
      logger.warn(`[WS ${this.symbolName}] disconnected`);
      this.#scheduleReconnect();
    });

    ws.on('error', (err) => {
      this.isAlive = false;
      this.lastError = { message: err.message, time: Date.now() };
      logger.error(`[WS ${this.symbolName}] error: ${err.message}`);
      // 'close' follows an error and handles the reconnect
    });

    ws.on('pong', () => {
      this.lastMessageAt = Date.now();
      this.isAlive = true;
    });
  }

  /** Kill the socket; the 'close' handler performs the single reconnect. */
  forceReconnect(reason = 'manual') {
    logger.warn(`[WS ${this.symbolName}] forcing reconnect (${reason})`);
    if (this.ws) {
      this.ws.terminate();
    } else if (this.shouldRun && !this.reconnectTimer) {
      this.#scheduleReconnect();
    }
  }

  ping() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.ping();
  }

  #scheduleReconnect() {
    if (this.reconnectTimer || !this.shouldRun) return;
    this.reconnectAttempts++;
    const delay = Math.min(1000 * Math.pow(1.5, this.reconnectAttempts), 60_000);
    logger.info(`[WS ${this.symbolName}] reconnecting in ${Math.round(delay / 1000)}s (attempt ${this.reconnectAttempts})`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.#open();
    }, delay);
  }
}

export default CryptoWebSocket;
