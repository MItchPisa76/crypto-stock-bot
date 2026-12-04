import dotenv from 'dotenv';
dotenv.config();

const num = (v, d) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : d;
};

const symbols = (process.env.SYMBOLS || 'BTC/USDT')
  .split(',')
  .map(s => s.trim().toUpperCase())
  .filter(Boolean);

// Absolute safety ceiling for leverage. The runtime setting can never exceed it.
const LEVERAGE_CEILING = num(process.env.MAX_LEVERAGE_CEILING, 5);

const config = {
  mode: process.env.MODE || 'paper',
  logLevel: process.env.LOG_LEVEL || 'info',

  crypto: {
    apiKey: process.env.BINANCE_API_KEY || '',
    secret: process.env.BINANCE_SECRET || '',
    testnet: process.env.BINANCE_TESTNET !== 'false',
    symbols,
    symbol: symbols[0], // primary symbol (dashboard / backward compatible)
    timeframe: process.env.TIMEFRAME || '5m',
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

  // How the bot acts on a signal:
  //   auto     -> executes by itself
  //   approve  -> creates a pending order that you must approve (dashboard/API)
  //   signals  -> only logs / alerts, never trades
  behavior: process.env.BEHAVIOR || 'approve',

  risk: {
    startingEquity: num(process.env.STARTING_EQUITY, 10_000),
    maxPositionPct: num(process.env.MAX_POSITION_PCT, 0.25), // max margin per position (fraction of equity)
    riskPerTradePct: num(process.env.RISK_PER_TRADE_PCT, 0.01), // equity risked per trade
    stopLossPct: num(process.env.STOP_LOSS_PCT, 0.02),
    takeProfitPct: num(process.env.TAKE_PROFIT_PCT, 0.04), // 0 disables
    maxDailyLossPct: num(process.env.MAX_DAILY_LOSS_PCT, 0.03),
    maxDrawdownPct: num(process.env.MAX_DRAWDOWN_PCT, 0.1),
    maxOpenPositions: num(process.env.MAX_OPEN_POSITIONS, 3),
    feePct: num(process.env.FEE_PCT, 0.001),
    slippagePct: num(process.env.SLIPPAGE_PCT, 0.0005),
    leverage: num(process.env.LEVERAGE, 1), // chosen at runtime, 1 = no leverage
    leverageCeiling: LEVERAGE_CEILING,
    pendingTtlMs: num(process.env.PENDING_TTL_MS, 15 * 60 * 1000),
  },

  server: {
    port: num(process.env.PORT, 3000),
    host: process.env.HOST || '127.0.0.1',
    token: process.env.DASHBOARD_TOKEN || '', // optional; if set, API calls need X-Auth-Token
  },
};

export default config;
