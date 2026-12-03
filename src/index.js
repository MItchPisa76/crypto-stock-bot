import config from './config.js';
import logger from './logger.js';
import cryptoWs from './exchange/cryptoWs.js';
import cryptoExchange from './exchange/crypto.js';
import { smaCrossSignal } from './strategy/smaCross.js';
import PaperExecutor from './executor/paper.js';

const executor = new PaperExecutor(10_000);
const SYMBOL = config.crypto.symbol;

// Rolling window of closes
let closes = [];

// Heartbeat settings
const HEARTBEAT_INTERVAL = 2 * 60 * 1000;      // every 2 minutes
const STALE_THRESHOLD = 12 * 60 * 1000;        // no candle for 12 min → stale

async function bootstrapHistory() {
  logger.info('Loading initial historical candles...');
  const candles = await cryptoExchange.fetchOHLCV(SYMBOL, config.crypto.timeframe, 100);
  closes = candles.map(c => c.close);
  logger.info(`Loaded ${closes.length} historical candles`);
}

function onNewCandle(candle) {
  closes.push(candle.close);
  if (closes.length > 150) closes.shift();

  const signal = smaCrossSignal(closes);
  const price = candle.close;

  executor.execute(signal, SYMBOL, price).then(() => {
    const stats = executor.getStats();
    logger.info(
      `[CANDLE] ${new Date(candle.timestamp).toISOString()} | ` +
      `Close: ${price.toFixed(2)} | Signal: ${signal.toUpperCase()} | ` +
      `Equity: $${stats.equity.toFixed(2)} | Trades: ${stats.totalTrades}`
    );
  });
}

function startHeartbeat() {
  setInterval(() => {
    const health = cryptoWs.getHealth();
    const stats = executor.getStats();
    const now = Date.now();

    logger.info(
      `[HEARTBEAT] Connected: ${health.connected} | ` +
      `Uptime: ${health.uptimeSeconds}s | ` +
      `Equity: $${stats.equity.toFixed(2)} | ` +
      `Open positions: ${stats.openPositions} | ` +
      `Total trades: ${stats.totalTrades}`
    );

    if (health.lastCandleAt && (now - health.lastCandleAt > STALE_THRESHOLD)) {
      logger.warn(
        `No new candle for ${Math.round((now - health.lastCandleAt) / 60000)} minutes → forcing reconnect`
      );
      cryptoWs.forceReconnect('stale stream');
    }

    if (cryptoWs.ws && cryptoWs.ws.readyState === 1) {
      cryptoWs.ws.ping();
    }
  }, HEARTBEAT_INTERVAL);
}

async function main() {
  logger.info(`Starting crypto-stock-bot in [${config.mode.toUpperCase()}] mode – WebSocket + Heartbeat`);
  logger.info(`Symbol: ${SYMBOL} | Timeframe: ${config.crypto.timeframe}`);

  await bootstrapHistory();

  cryptoWs.onKline(onNewCandle);
  cryptoWs.connect();

  startHeartbeat();

  process.on('SIGINT', () => {
    logger.info('Shutting down gracefully...');
    cryptoWs.close();
    process.exit(0);
  });
}

main().catch(err => {
  logger.error(`Fatal error: ${err.message}`);
  process.exit(1);
});
