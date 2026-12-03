import Alpaca from '@alpacahq/alpaca-trade-api';
import config from '../config.js';
import logger from '../logger.js';

class StocksExchange {
  constructor() {
    this.alpaca = new Alpaca({
      keyId: config.stocks.apiKey,
      secretKey: config.stocks.secret,
      paper: config.stocks.paper,
      usePolygon: false,
    });

    if (config.stocks.paper) {
      logger.info('Stocks exchange running in PAPER mode (Alpaca)');
    }
  }

  async fetchBars(symbol = config.stocks.symbol, timeframe = '5Min', limit = 100) {
    try {
      const bars = await this.alpaca.getBarsV2(symbol, {
        timeframe,
        limit,
      });

      const result = [];
      for await (const bar of bars) {
        result.push({
          timestamp: bar.Timestamp,
          open: bar.OpenPrice,
          high: bar.HighPrice,
          low: bar.LowPrice,
          close: bar.ClosePrice,
          volume: bar.Volume,
        });
      }
      return result;
    } catch (err) {
      logger.error(`Failed to fetch stock bars: ${err.message}`);
      throw err;
    }
  }
}

export default new StocksExchange();
