import WebSocket from 'ws';
import config from '../config.js';
import logger from '../logger.js';

class CryptoWebSocket {
  constructor() {
    this.ws = null;
    this.symbol = config.crypto.symbol.replace('/', '').toLowerCase();
    this.timeframe = config.crypto.timeframe;
    this.callbacks = [];
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 15;

    this.lastMessageAt = null;
    this.lastCandleAt = null;
    this.connectedAt = null;
    this.isAlive = false;
  }

  onKline(callback) {
    this.callbacks.push(callback);
  }

  getHealth() {
    return {
      connected: this.isAlive,
      lastMessageAt: this.lastMessageAt,
      lastCandleAt: this.lastCandleAt,
      uptimeSeconds: this.connectedAt
        ? Math.floor((Date.now() - this.connectedAt) / 1000)
        : 0,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  connect() {
    const baseUrl = config.crypto.testnet
      ? 'wss://stream.testnet.binance.vision/ws'
      : 'wss://stream.binance.com:9443/ws';

    const stream = `${this.symbol}@kline_${this.timeframe}`;
    const url = `${baseUrl}/${stream}`;

    logger.info(`Connecting to Binance WebSocket: ${url}`);

    this.ws = new WebSocket(url);

    this.ws.on('open', () => {
      this.isAlive = true;
      this.connectedAt = Date.now();
      this.lastMessageAt = Date.now();
      this.reconnectAttempts = 0;
      logger.info('WebSocket connected – real-time klines active');
    });

    this.ws.on('message', (data) => {
      this.lastMessageAt = Date.now();
      this.isAlive = true;

      try {
        const message = JSON.parse(data.toString());
        const k = message.k;

        if (k && k.x) {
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

          this.callbacks.forEach(cb => cb(candle));
        }
      } catch (err) {
        logger.error(`WebSocket message parse error: ${err.message}`);
      }
    });

    this.ws.on('close', () => {
      this.isAlive = false;
      logger.warn('WebSocket disconnected');
      this.reconnect();
    });

    this.ws.on('error', (err) => {
      this.isAlive = false;
      logger.error(`WebSocket error: ${err.message}`);
    });

    this.ws.on('pong', () => {
      this.lastMessageAt = Date.now();
      this.isAlive = true;
    });
  }

  forceReconnect(reason = 'manual') {
    logger.warn(`Forcing WebSocket reconnect (${reason})`);
    if (this.ws) {
      this.ws.terminate();
    }
    this.isAlive = false;
    this.reconnect();
  }

  reconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      logger.error('Max reconnect attempts reached. Manual intervention needed.');
      return;
    }

    this.reconnectAttempts++;
    const delay = Math.min(1000 * Math.pow(1.5, this.reconnectAttempts), 60000);

    logger.info(`Reconnecting in ${Math.round(delay / 1000)}s (attempt ${this.reconnectAttempts})...`);
    setTimeout(() => this.connect(), delay);
  }

  close() {
    if (this.ws) {
      this.ws.close();
    }
  }
}

export default new CryptoWebSocket();
