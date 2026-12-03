import { SMA } from 'technicalindicators';
import config from '../config.js';
import logger from '../logger.js';

/**
 * Simple Moving Average Crossover
 * Returns: 'buy' | 'sell' | 'hold'
 */
export function smaCrossSignal(closes) {
  const { fastPeriod, slowPeriod } = config.strategy;

  if (closes.length < slowPeriod + 2) {
    return 'hold';
  }

  const fastSMA = SMA.calculate({ period: fastPeriod, values: closes });
  const slowSMA = SMA.calculate({ period: slowPeriod, values: closes });

  const prevFast = fastSMA[fastSMA.length - 2];
  const prevSlow = slowSMA[slowSMA.length - 2];
  const currFast = fastSMA[fastSMA.length - 1];
  const currSlow = slowSMA[slowSMA.length - 1];

  if (prevFast <= prevSlow && currFast > currSlow) {
    logger.info(`SMA Cross → BUY signal (fast ${currFast.toFixed(2)} > slow ${currSlow.toFixed(2)})`);
    return 'buy';
  }

  if (prevFast >= prevSlow && currFast < currSlow) {
    logger.info(`SMA Cross → SELL signal (fast ${currFast.toFixed(2)} < slow ${currSlow.toFixed(2)})`);
    return 'sell';
  }

  return 'hold';
}
