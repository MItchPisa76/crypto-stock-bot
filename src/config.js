import { ENV_FILE } from './loadEnv.js'; // first: .env is read before the modules below look at process.env
import fs from 'fs';
import { loadStoredAssets } from './assetStore.js';
import { validTimeZone } from './utils/tz.js';
import { setAccountCurrency } from './utils/money.js';

const DEMO_MODE = ['true', '1', 'yes', 'on'].includes(String(process.env.DEMO).toLowerCase()) || process.argv.includes('--demo');

const num = (v, d) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : d;
};
const bool = (v, d) => (v === undefined || v === '' ? d : !['false', '0', 'no', 'off'].includes(String(v).toLowerCase()));

// ---- optional JSON config file (bot.config.json or $BOT_CONFIG) ----------------------
// Merged over the defaults/env. Keys: assets, timeframe, behavior, strategy, risk, overrides.
function loadFile() {
  const file = process.env.BOT_CONFIG || 'bot.config.json';
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`Could not read ${file}: ${err.message}`);
    process.exit(1);
  }
  return {};
}
const file = loadFile();

function parseJsonEnv(name) {
  if (!process.env[name]) return {};
  try { return JSON.parse(process.env[name]); } catch {
    console.error(`${name} is not valid JSON`);
    process.exit(1);
  }
}

// ---- assets ---------------------------------------------------------------------------
// ASSETS="binance:BTC/USDT,bybit:ETH/USDT,kraken:SOL/USD,alpaca:AAPL,alpaca:TSLA,oanda:EUR/USD"
// "BTC/USDT" alone uses the default EXCHANGE, a bare "AAPL" is an Alpaca stock.
// SYMBOLS is the old name and still works.
const DEMO_ASSETS = 'binance:BTC/USDT,bybit:ETH/USDT,kraken:SOL/USD,coinbase:BTC/USD,alpaca:AAPL,oanda:EUR/USD';
const storedAssets = DEMO_MODE ? null : loadStoredAssets(); // saved from the dashboard
const rawAssets = storedAssets
  || file.assets
  || (process.env.ASSETS || process.env.SYMBOLS || (DEMO_MODE ? DEMO_ASSETS : 'BTC/USDT')).split(',');
const assetSpecs = rawAssets.map(s => String(s).trim()).filter(Boolean);

const LEVERAGE_CEILING = num(process.env.MAX_LEVERAGE_CEILING, 5);

// Your time zone: the daily loss limit and the daily summary start a new day at midnight here
const firstZone = (...zones) => zones.find(z => z && validTimeZone(z)) || 'UTC';
const TIMEZONE = firstZone(process.env.TIMEZONE, process.env.DAILY_SUMMARY_TZ, process.env.TZ, Intl.DateTimeFormat().resolvedOptions().timeZone);

const config = {
  mode: process.env.MODE || 'paper',
  demo: DEMO_MODE, // fake market data, no network or keys needed (dashboard preview)
  logLevel: process.env.LOG_LEVEL || 'info',

  // How often live prices, stops and the dashboard refresh (seconds). Signals still use closed candles.
  refreshSeconds: num(file.refreshSeconds ?? process.env.REFRESH_SECONDS, 5),

  assets: assetSpecs,
  assetsFromDashboard: !!storedAssets,

  crypto: {
    exchange: (process.env.EXCHANGE || 'binance').toLowerCase(), // default venue for bare "BTC/USDT"
    apiKey: process.env.BINANCE_API_KEY || '',
    secret: process.env.BINANCE_SECRET || '',
    testnet: bool(process.env.BINANCE_TESTNET, true), // only says that BINANCE_API_KEY is a testnet key (Test connection); prices are always the real market's
    symbol: assetSpecs.find(s => s.includes('/'))?.split(':').pop() || 'BTC/USDT', // primary crypto symbol (backtest)
    timeframe: file.timeframe || process.env.TIMEFRAME || '5m',
  },

  stocks: {
    apiKey: process.env.ALPACA_API_KEY || '',
    secret: process.env.ALPACA_SECRET_KEY || '',
    paper: bool(process.env.ALPACA_PAPER, true),
    feed: process.env.ALPACA_FEED || 'iex', // iex (free) | sip (paid)
    timeframe: process.env.STOCK_TIMEFRAME || '5m',
    symbol: 'AAPL',
  },

  // Forex market data from OANDA (v20 REST). A free practice account token is enough for paper trading.
  // Optional: off unless OANDA_API_TOKEN is set (or FOREX_ENABLED=true); FOREX_ENABLED=false hides it even with a token.
  forex: {
    enabled: bool(process.env.FOREX_ENABLED, !!process.env.OANDA_API_TOKEN),
    token: process.env.OANDA_API_TOKEN || '',
    env: (process.env.OANDA_ENV || 'practice').toLowerCase(), // practice | live (only changes the data host)
    timeframe: process.env.FOREX_TIMEFRAME || process.env.TIMEFRAME || '5m',
    slippagePct: num(process.env.FOREX_SLIPPAGE_PCT, 0.00002), // the spread is charged as the fee; this is extra
  },

  // Real-money trading (off unless LIVE_TRADING=true). Each asset is switched on separately in the dashboard.
  live: {
    enabled: bool(process.env.LIVE_TRADING, false) && !DEMO_MODE,
    sandbox: bool(process.env.LIVE_SANDBOX, false), // exchange test mode (Binance testnet, Alpaca paper...): real orders, fake money
    maxOrder: num(process.env.LIVE_MAX_ORDER, 50), // most one real buy may spend, in the pair's quote currency (USD, USDT, EUR...)
    maxDailyLoss: num(process.env.LIVE_MAX_DAILY_LOSS, 25), // realized real-money loss that blocks new real buys until tomorrow (UTC)
    maxPositions: num(process.env.LIVE_MAX_POSITIONS, 2), // open real positions at once
    // real CFDs and real shorts: a lock on top of LIVE_TRADING, only on a platform that offers them (eToro), at 1x
    cfd: bool(process.env.LIVE_CFD, false),
  },

  // Entry/exit rules (can be overridden per asset, see `overrides`).
  strategy: {
    name: process.env.STRATEGY || 'crossover',     // crossover | breakout | dip (see src/strategy/index.js)
    // crossover
    type: process.env.STRATEGY_TYPE || 'sma',      // sma | ema
    fastPeriod: num(process.env.FAST_PERIOD, 9),
    slowPeriod: num(process.env.SLOW_PERIOD, 21),
    trendPeriod: num(process.env.TREND_PERIOD, 0),    // >0: only buy when price is above EMA(trendPeriod)
    rsiPeriod: num(process.env.RSI_PERIOD, 14),
    rsiBuyMax: num(process.env.RSI_BUY_MAX, 100),     // skip buys when RSI is above this (100 = off)
    rsiExit: num(process.env.RSI_EXIT, 0),            // sell when RSI reaches this (0 = off)
    exitOnCross: bool(process.env.EXIT_ON_CROSS, true), // false: leave only via stop / take-profit / trailing
    entryWindow: num(process.env.ENTRY_WINDOW, 5),    // still buy up to N candles after the cross while the filters pass (1 = cross candle only)
    minGap: num(process.env.MIN_GAP, 0.25),           // fast must be this many average candle moves above slow to buy (0 = off)
    gapPeriod: num(process.env.GAP_PERIOD, 14),       // candles used for the average move
    cooldownCandles: num(process.env.COOLDOWN_CANDLES, 0), // wait N candles after closing before re-entering (all strategies)
    // breakout: buy above the highest close of N candles, sell below the lowest close of M candles
    breakoutEntry: num(process.env.BREAKOUT_ENTRY, 20),
    breakoutExit: num(process.env.BREAKOUT_EXIT, 10),
    breakoutTrend: num(process.env.BREAKOUT_TREND, 0), // >0: only buy above EMA(n)
    // dip: in an uptrend, buy a sharp short drop, sell the bounce
    dipTrend: num(process.env.DIP_TREND, 200),         // only buy above EMA(n)
    dipRsiPeriod: num(process.env.DIP_RSI_PERIOD, 2),
    dipBuyBelow: num(process.env.DIP_BUY_BELOW, 10),   // buy when RSI(dipRsiPeriod) is at or below this
    dipSellAbove: num(process.env.DIP_SELL_ABOVE, 70), // sell when RSI reaches this...
    dipExitPeriod: num(process.env.DIP_EXIT_PERIOD, 5), // ...or the close is above SMA(n)
    ...(file.strategy || {}),
  },

  timezone: TIMEZONE,

  // The paper account's currency. Broker stocks priced in another currency (IBKR, Saxo) are converted
  // at the broker's rate; crypto pairs, Alpaca and OANDA amounts count as account money as before.
  account: {
    currency: ['USD', 'EUR'].includes(String(process.env.ACCOUNT_CURRENCY).toUpperCase()) ? String(process.env.ACCOUNT_CURRENCY).toUpperCase() : 'USD',
  },

  // How the bot acts on a signal:
  //   auto     -> executes by itself
  //   approve  -> creates a pending order that you must approve (dashboard/API)
  //   signals  -> only logs / alerts, never trades
  behavior: file.behavior || process.env.BEHAVIOR || 'approve',

  risk: {
    startingEquity: num(process.env.STARTING_EQUITY, 10_000),
    maxPositionPct: num(process.env.MAX_POSITION_PCT, 0.25), // max margin per position (fraction of equity)
    riskPerTradePct: num(process.env.RISK_PER_TRADE_PCT, 0.01), // equity risked per trade
    stopLossPct: num(process.env.STOP_LOSS_PCT, 0.02),
    takeProfitPct: num(process.env.TAKE_PROFIT_PCT, 0.04), // 0 disables
    trailingStopPct: num(process.env.TRAILING_STOP_PCT, 0), // 0 disables; follows the highest price
    takeProfitRunPct: num(process.env.TAKE_PROFIT_RUN_PCT, 0), // >0: at the take-profit keep rising, sell on a drop this big from the high (paper and real money); 0 = sell at the take-profit
    maxDailyLossPct: num(process.env.MAX_DAILY_LOSS_PCT, 0.03),
    maxDrawdownPct: num(process.env.MAX_DRAWDOWN_PCT, 0.1),
    maxOpenPositions: num(process.env.MAX_OPEN_POSITIONS, 3),
    maxGroupExposurePct: num(process.env.MAX_GROUP_EXPOSURE_PCT, 0.5), // all open crypto (or stocks, or forex) together, share of the account; 1 = no limit
    stopAtrMult: num(process.env.STOP_ATR_MULT, 0),    // >0: stop distance = this many ATRs (replaces STOP_LOSS_PCT), 0 = fixed %
    atrPeriod: num(process.env.ATR_PERIOD, 14),
    feePct: num(process.env.FEE_PCT, 0.001), // used when FEE_PCT / file sets it; otherwise the per-exchange fee applies
    feePctSet: process.env.FEE_PCT !== undefined || (file.risk && file.risk.feePct !== undefined),
    stockFeePct: num(process.env.STOCK_FEE_PCT, 0), // Alpaca is commission-free
    // regulatory fees on stock sells (see fees.js); set STOCK_SEC_FEE_PCT=0 and STOCK_TAF_PER_SHARE=0 to ignore them
    stockSellFees: {
      secPct: num(process.env.STOCK_SEC_FEE_PCT, 0.0000206),
      tafPerShare: num(process.env.STOCK_TAF_PER_SHARE, 0.000195),
      tafMax: num(process.env.STOCK_TAF_MAX, 9.79),
    },
    slippagePct: num(process.env.SLIPPAGE_PCT, 0.0005),
    leverage: num(process.env.LEVERAGE, 1), // chosen at runtime, 1 = no leverage (crypto only)
    leverageCeiling: LEVERAGE_CEILING,
    pendingTtlMs: num(process.env.PENDING_TTL_MS, DEMO_MODE ? 40_000 : 15 * 60 * 1000), // demo candles arrive every few seconds
    ...(file.risk || {}),
  },

  // Per-asset overrides, keyed by asset id ("bybit:ETH/USDT"), e.g.
  // {"alpaca:AAPL": {"timeframe":"1h","strategy":{"type":"ema","fastPeriod":5},"risk":{"stopLossPct":0.03}}}
  overrides: { ...(file.overrides || {}), ...parseJsonEnv('ASSET_OVERRIDES') },

  // Taker fee per venue, e.g. {"kraken":0.0026,"alpaca":0}; beats the built-in table
  fees: { ...(file.fees || {}), ...parseJsonEnv('FEES') },

  // Email alerts over SMTP (Gmail by default: SMTP_USER = your address, SMTP_PASS = an app password)
  email: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: num(process.env.SMTP_PORT, 465),
    user: process.env.SMTP_USER || '',
    pass: (process.env.SMTP_PASS || '').replace(/\s+/g, ''), // Google shows app passwords in groups of 4
    from: process.env.EMAIL_FROM || process.env.SMTP_USER || '',
    to: process.env.EMAIL_TO || process.env.SMTP_USER || '',
    on: bool(process.env.EMAIL_ALERTS, true),          // can be switched in the dashboard
    events: (process.env.EMAIL_EVENTS || 'signal,approval,trade').split(',').map(s => s.trim()).filter(Boolean),
    maxPerHour: num(process.env.EMAIL_MAX_PER_HOUR, 20),
    batchMs: num(process.env.EMAIL_BATCH_SECONDS, 10) * 1000, // events this close together go in one email
    dashboardUrl: process.env.DASHBOARD_URL || '',
  },

  // Telegram alerts: a bot from @BotFather; the chat comes from TELEGRAM_CHAT_ID or the dashboard's Connect button
  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    chatId: process.env.TELEGRAM_CHAT_ID || '',
    on: bool(process.env.TELEGRAM_ALERTS, true),
    events: (process.env.TELEGRAM_EVENTS || 'signal,approval,trade').split(',').map(s => s.trim()).filter(Boolean),
    maxPerHour: num(process.env.TELEGRAM_MAX_PER_HOUR, 60),
    batchMs: num(process.env.TELEGRAM_BATCH_SECONDS, 3) * 1000,
    apiBase: process.env.TELEGRAM_API || 'https://api.telegram.org',
    commands: bool(process.env.TELEGRAM_COMMANDS, true), // /list, /stop, /mode... from the connected chat
    dashboardUrl: process.env.DASHBOARD_URL || '',
  },

  // End-of-day summary by email / Telegram (time can also be changed in the dashboard)
  daily: {
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(process.env.DAILY_SUMMARY_TIME || '') ? process.env.DAILY_SUMMARY_TIME : '23:55',
    tz: firstZone(process.env.DAILY_SUMMARY_TZ, TIMEZONE),
    on: bool(process.env.DAILY_SUMMARY, true),
  },

  // News: headlines per asset scored by Claude, optionally blocking buys (off by default)
  news: {
    enabled: bool(process.env.NEWS_ENABLED, false),     // fetch, score and show headlines
    filter: bool(process.env.NEWS_FILTER, false),       // block buys on bad news (switchable in the dashboard)
    // who scores headlines: auto = Claude when ANTHROPIC_API_KEY is set, otherwise built-in keyword rules (free)
    scorer: ['auto', 'claude', 'keywords'].includes(process.env.NEWS_SCORER) ? process.env.NEWS_SCORER : 'auto',
    model: process.env.NEWS_MODEL || 'claude-opus-5-5', // Claude model that scores the headlines (ANTHROPIC_API_KEY)
    effort: ['low', 'medium', 'high', 'xhigh', 'max'].includes(process.env.NEWS_EFFORT) ? process.env.NEWS_EFFORT : 'low',
    alpacaNewsApi: process.env.ALPACA_NEWS_API || 'https://data.alpaca.markets/v1beta1/news', // uses ALPACA_API_KEY / ALPACA_SECRET_KEY
    refreshMinutes: num(process.env.NEWS_REFRESH_MINUTES, 10),
    lookbackHours: num(process.env.NEWS_LOOKBACK_HOURS, 72),    // headlines older than this do not count
    halfLifeHours: num(process.env.NEWS_HALF_LIFE_HOURS, 12),   // a headline's weight halves every N hours
    minRelevance: num(process.env.NEWS_MIN_RELEVANCE, 0.3),     // ignore headlines less relevant than this (0..1)
    minWeight: num(process.env.NEWS_MIN_WEIGHT, 0.5),           // the score only blocks with at least this much recent, relevant news
    minScore: num(process.env.NEWS_MIN_SCORE, -0.3),            // block buys when the score is below this (-1..1)
    highRiskHours: num(process.env.NEWS_HIGH_RISK_HOURS, 24),   // block buys this close to a high-risk event (0 = off)
    highRiskEvents: (process.env.NEWS_HIGH_RISK_EVENTS || 'earnings,central_bank,regulation,security_breach,delisting,bankruptcy,fraud,token_unlock')
      .split(',').map(x => x.trim()).filter(Boolean),
    batchSize: num(process.env.NEWS_BATCH_SIZE, 20),            // headlines per Claude request
    maxScoredPerHour: num(process.env.NEWS_MAX_SCORED_PER_HOUR, 200), // cost guard
    maxBacktestScore: num(process.env.NEWS_MAX_BACKTEST_SCORE, 2000), // cost guard for --news-download
  },

  server: {
    port: num(process.env.PORT, 3000),
    host: process.env.HOST || '127.0.0.1',
    token: process.env.DASHBOARD_TOKEN || '', // optional; if set, API calls need X-Auth-Token
  },
};

setAccountCurrency(config.account.currency);

export { ENV_FILE };

export default config;
