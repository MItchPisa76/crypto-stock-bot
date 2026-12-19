import fs from 'fs';
import path from 'path';
import { fetchClosedCandles } from '../exchange/data.js';
import { timeframeToMs } from '../utils/time.js';
import { dataPath } from '../dataDir.js';

const DAY = 86_400_000;

export function cachePath(asset, timeframe, dir = dataPath('candles')) {
  return path.join(dir, `${asset.venue}_${asset.symbol.replace(/[^A-Za-z0-9]+/g, '-')}_${timeframe}.json`);
}

export function saveCandles(file, candles) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(candles));
}

export function loadCandles(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** CSV with header: timestamp,open,high,low,close[,volume]  (timestamp in ms or ISO date). */
export function loadCsv(file) {
  const lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const head = lines.shift().toLowerCase().split(',').map(s => s.trim());
  const col = (name) => head.indexOf(name);
  const [it, io, ih, il, ic, iv] = ['timestamp', 'open', 'high', 'low', 'close', 'volume'].map(col);
  if ([it, io, ih, il, ic].some(i => i < 0)) throw new Error('CSV needs the columns: timestamp,open,high,low,close[,volume]');
  return cleanCandles(lines.map((line) => {
    const p = line.split(',');
    const ts = /^\d+$/.test(p[it]) ? Number(p[it]) : new Date(p[it]).getTime();
    return { timestamp: ts, open: +p[io], high: +p[ih], low: +p[il], close: +p[ic], volume: iv >= 0 ? +p[iv] : 0 };
  }));
}

/** Sort, drop duplicates and rows with invalid prices. */
export function cleanCandles(candles) {
  const seen = new Set();
  return candles
    .filter(c => Number.isFinite(c.timestamp) && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp)
    .filter(c => (seen.has(c.timestamp) ? false : (seen.add(c.timestamp), true)));
}

/** How many candles are missing between the first and last timestamp (crypto trades 24/7). */
export function countGaps(candles, timeframe) {
  if (candles.length < 2) return 0;
  const tf = timeframeToMs(timeframe);
  return Math.round((candles[candles.length - 1].timestamp - candles[0].timestamp) / tf) + 1 - candles.length;
}

/** Download history in pages (exchanges cap each request), oldest first. */
export async function downloadHistory(asset, timeframe, sinceMs, { onProgress = () => {}, maxPages = 5000 } = {}) {
  const tf = timeframeToMs(timeframe);
  const all = [];

  if (asset.type === 'stock') {
    // Alpaca pages internally; ask for everything since `sinceMs`
    all.push(...await fetchClosedCandles(asset, timeframe, { limit: 1e9, since: sinceMs }));
    onProgress(all.length);
    return cleanCandles(all);
  }

  let since = sinceMs;
  for (let page = 0; page < maxPages; page++) {
    const chunk = await fetchClosedCandles(asset, timeframe, { limit: 1000, since });
    const fresh = chunk.filter(c => !all.length || c.timestamp > all[all.length - 1].timestamp);
    if (!fresh.length) break;
    all.push(...fresh);
    onProgress(all.length);
    since = fresh[fresh.length - 1].timestamp + tf;
    if (since > Date.now() - tf) break;
  }
  return cleanCandles(all);
}

/** Seeded regime-switching random walk. For TESTING the tooling only - not real market data. */
export function generateSynthetic({ n = 5000, timeframe = '1h', seed = 1, start = 1_600_000_000_000, startPrice = 100 } = {}) {
  let a = seed >>> 0;
  const rand = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());
  const tf = timeframeToMs(timeframe);
  const regimes = [{ drift: 0.0004, vol: 0.006 }, { drift: -0.0004, vol: 0.009 }, { drift: 0, vol: 0.004 }];
  let reg = regimes[0];
  let price = startPrice;
  const out = [];
  for (let i = 0; i < n; i++) {
    if (i % 400 === 0) reg = regimes[Math.floor(rand() * regimes.length)];
    const open = price;
    const close = open * Math.exp(reg.drift + reg.vol * gauss());
    const wick = Math.abs(gauss()) * reg.vol * 0.5;
    out.push({
      timestamp: start + i * tf, open, close,
      high: Math.max(open, close) * (1 + wick * rand()),
      low: Math.min(open, close) * (1 - wick * rand()),
      volume: 1000 * (1 + rand()),
    });
    price = close;
  }
  return out;
}

export { DAY };
