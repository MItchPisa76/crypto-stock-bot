import cryptoExchange from './exchange/crypto.js';
import { BacktestEngine } from './backtest/engine.js';
import config from './config.js';
import logger from './logger.js';

async function runBacktest() {
  const symbol = config.crypto.symbol;
  const timeframe = config.crypto.timeframe;
  const limit = 500;

  logger.info(`Starting backtest → ${symbol} ${timeframe} (${limit} candles)`);

  const candles = await cryptoExchange.fetchOHLCV(symbol, timeframe, limit);
  logger.info(`Loaded ${candles.length} candles`);

  const engine = new BacktestEngine({
    initialCapital: 10_000,
    commission: 0.001,
    positionSizePct: 0.95,
  });

  const results = engine.run(candles);

  console.log('\n========== BACKTEST RESULTS ==========');
  console.log(`Symbol:              ${symbol}`);
  console.log(`Timeframe:           ${timeframe}`);
  console.log(`Initial Capital:     $${results.initialCapital.toFixed(2)}`);
  console.log(`Final Equity:        $${results.finalEquity.toFixed(2)}`);
  console.log(`Total Return:        ${results.totalReturnPct.toFixed(2)}%`);
  console.log(`Max Drawdown:        ${results.maxDrawdownPct.toFixed(2)}%`);
  console.log(`Total Trades:        ${results.totalTrades}`);
  console.log(`Win Rate:            ${results.winRatePct.toFixed(1)}%`);
  console.log('======================================\n');
}

runBacktest().catch(err => {
  logger.error(err.message);
  process.exit(1);
});
