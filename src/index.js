import config from './config.js';
import logger from './logger.js';
import { getSettings } from './settings.js';
import Trader from './trader.js';
import { startPlugins } from './core/plugins/boot.js';

const HEARTBEAT_INTERVAL = 2 * 60 * 1000; // every 2 minutes

async function main() {
  const { registry } = await startPlugins(); // before the trader, so the plugins' venues are known
  const trader = new Trader({ plugins: registry });
  const s = getSettings();
  logger.info(
    `Starting crypto-stock-bot in [${config.mode.toUpperCase()}] mode | ` +
    `${trader.symbols.join(', ')} ${trader.timeframe} | behavior=${s.behavior} | leverage=${s.leverage}x`
  );
  if (s.behavior === 'approve') {
    logger.info('Behavior is "approve": run the dashboard (npm start) to approve orders, or set BEHAVIOR=auto|signals');
  }

  await trader.start();
  trader.startDailySummary();

  const hb = setInterval(() => {
    const st = trader.getStatus();
    logger.info(
      `[HEARTBEAT] equity ${st.equity.toFixed(2)} $ | open ${st.openPositions} | trades ${st.totalTrades} | ` +
      `halted ${st.risk.halted}`
    );
    trader.heartbeat();
  }, HEARTBEAT_INTERVAL);

  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      logger.info('Saving state and shutting down...');
      clearInterval(hb);
      trader.shutdown();
      process.exit(0);
    });
  }
}

main().catch(err => {
  logger.error(`Fatal error: ${err.message}`);
  process.exit(1);
});
