import ccxt from 'ccxt';
import config from '../config.js';
import logger from '../logger.js';

class CryptoExchange {
  constructor() {
    this.exchange = new ccxt.binance({
      apiKey: config.crypto.apiKey,
      secret: config.crypto.secret,
      enableRateLimit: true,
      options: { defaultType: 'spot' },
    });

    if (config.crypto.testnet) {
      this.exchange.setSandboxMode(true);
      logger.info('Crypto exchange running in TESTNET / paper mode');
    }
  }

  async fetchOHLCV(symbol = config.crypto.symbol, timeframe = config.crypto.timeframe, limit = 100) {
    try {
      const ohlcv = await this.exchange.fetchOHLCV(symbol, timeframe, undefined, limit);
      return ohlcv.map(c => ({
        timestamp: c[0],
        open: c[1],
        high: c[2],
        low: c[3],
        close: c[4],
        volume: c[5],
      }));
    } catch (err) {
      logger.error(`Failed to fetch OHLCV: ${err.message}`);
      throw err;
    }
  }

  async fetchTicker(symbol = config.crypto.symbol) {
    return this.exchange.fetchTicker(symbol);
  }
}

export default new CryptoExchange();
