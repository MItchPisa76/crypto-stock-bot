/**
 * The prices behind a closed trade's chart (GET /api/trade-history?id=&from=&to=): the asset's closes from a
 * little before the open to a little after the close. Taken from the bot's memory when it still holds them
 * (the last 200 candles), else read from the exchange (read only), else whatever memory has, with a note.
 */
import { timeframeToMs } from '../../utils/time.js';

// candle sizes every venue knows, smallest first; the chart asks for the smallest that fits MAX_POINTS
const SIZES = ['1m', '5m', '15m', '30m', '1h', '1d'];
const MAX_POINTS = 300;
const CACHE = 50; // closed trades do not change: keep the last answers

/** Read the request: { id, from, to } or null. */
export function parseQuery(q = {}) {
  const id = typeof q.id === 'string' ? q.id : '';
  const from = Number(q.from);
  const to = Number(q.to);
  if (!id || !Number.isFinite(from) || !Number.isFinite(to) || from <= 0 || to < from) return null;
  return { id, from, to };
}

/** The candle size and the time window to draw: a margin of a quarter of the trade (at least 5 candles) each side. */
export function windowFor(from, to, timeframe) {
  const base = timeframeToMs(timeframe);
  const span = Math.max(to - from, base);
  const sizes = SIZES.filter((s) => timeframeToMs(s) >= base);
  const fits = (s) => {
    const tf = timeframeToMs(s);
    const pad = Math.max(span / 4, tf * 5);
    return (span + 2 * pad) / tf <= MAX_POINTS;
  };
  const size = sizes.find(fits) || sizes[sizes.length - 1] || timeframe;
  const tf = timeframeToMs(size);
  const pad = Math.max(span / 4, tf * 5);
  return { timeframe: size, start: from - pad, end: to + pad, limit: Math.ceil((span + 2 * pad) / tf) + 2 };
}

/**
 * Make the answer for one trade. `trader` = the trader handle; `fetchCandles(asset, timeframe, { since, limit })`
 * = core exchange/data.js fetchClosedCandles (a fake in the tests). Never throws.
 */
export function makeHistory(fetchCandles) {
  const cache = new Map();
  return async function tradeHistory(trader, q) {
    const state = q && trader?.assetState(q.id);
    if (!state) return { points: [], note: 'The bot no longer watches this asset, so its prices are not known.' };
    const w = windowFor(q.from, q.to, state.timeframe);
    const key = `${q.id}|${q.from}|${q.to}`;
    if (cache.has(key)) return cache.get(key);

    const memory = trader.priceHistory(q.id, w.start, 2000).filter((p) => p.t <= w.end);
    const memoryCovers = memory.length > 1 && memory[0].t <= q.from;
    let answer;
    if (memoryCovers) answer = { points: memory, timeframe: state.timeframe, source: 'memory' };
    else if (trader.demo()) answer = { points: memory, timeframe: state.timeframe, source: 'memory', note: memoryNote(memory) };
    else {
      try {
        const candles = await fetchCandles(state.asset, w.timeframe, { since: Math.floor(w.start), limit: w.limit });
        const points = (candles || []).filter((c) => c.timestamp >= w.start && c.timestamp <= w.end).map((c) => ({ t: c.timestamp, price: c.close }));
        answer = points.length > 1
          ? { points, timeframe: w.timeframe, source: 'exchange' }
          : { points: memory, timeframe: state.timeframe, source: 'memory', note: `The exchange sent no prices for that time. ${memoryNote(memory)}` };
      } catch (e) {
        return { points: memory, timeframe: state.timeframe, source: 'memory', note: `Could not read the prices from the exchange (${e.message}). ${memoryNote(memory)}` };
      }
    }
    if (!answer.note) { // keep only full answers; a failed read is tried again next time
      cache.set(key, answer);
      if (cache.size > CACHE) cache.delete(cache.keys().next().value);
    }
    return answer;
  };
}

const memoryNote = (memory) => (memory.length > 1 ? 'Shown: the part the bot still keeps in memory.' : 'The bot no longer keeps the prices of that time.');
