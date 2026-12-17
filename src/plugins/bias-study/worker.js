// Runs the bias report off the main thread, so the bot keeps ticking while it works.
// The strategy plugins are loaded here (src/strategy/index.js) because the walk-forward trades strategy-bias.
import { parentPort, workerData } from 'worker_threads';
import { STRATEGY_NAMES } from '../../strategy/index.js';
import { biasReport } from './report.js';

try {
  parentPort.postMessage({ ok: true, result: biasReport(workerData.candles, { ...workerData, canTrade: STRATEGY_NAMES.includes('bias') }) });
} catch (err) {
  parentPort.postMessage({ ok: false, message: err.message });
}
