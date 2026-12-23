import { parentPort, workerData } from 'worker_threads';
import { compareStrategies } from './compare.js';

// Runs a strategy comparison off the main thread so the live bot keeps ticking.
try {
  parentPort.postMessage({ ok: true, result: compareStrategies(workerData.candles, workerData.baseOpts, workerData.names ? { names: workerData.names } : undefined) });
} catch (err) {
  parentPort.postMessage({ ok: false, message: err.message });
}
