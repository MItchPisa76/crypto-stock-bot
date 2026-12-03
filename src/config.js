import dotenv from 'dotenv';
dotenv.config();

const config = {
  mode: process.env.MODE || 'paper',
  logLevel: process.env.LOG_LEVEL || 'info',

  crypto: {
    apiKey: process.env.BINANCE_API_KEY || '',
    secret: process.env.BINANCE_SECRET || '',
    testnet: process.env.BINANCE_TESTNET !== 'false',
    symbol: 'BTC/USDT',
    timeframe: '5m',
  },

  stocks: {
    apiKey: process.env.ALPACA_API_KEY || '',
    secret: process.env.ALPACA_SECRET_KEY || '',
    paper: process.env.ALPACA_PAPER !== 'false',
    symbol: 'AAPL',
  },

  strategy: {
    fastPeriod: 9,
    slowPeriod: 21,
  },

  risk: {
    maxPositionPct: 0.1,
  }
};

export default config;
