import { parentPort, workerData } from 'worker_threads';
import { filterReport } from './study.js';
import { EventStore } from '../events/index.js';

// Runs the calendar filter report off the main thread so the live bot keeps ticking.
try {
  const { events, ...rest } = workerData;
  parentPort.postMessage({ ok: true, result: filterReport({ ...rest, events: events ? EventStore.fromJSON(events) : null }) });
} catch (err) {
  parentPort.postMessage({ ok: false, message: err.message });
}
