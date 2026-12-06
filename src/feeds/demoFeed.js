import { timeframeToMs } from '../utils/time.js';

const FOREX_PRICES = { 'EUR/USD': 1.08, 'GBP/USD': 1.27, 'USD/JPY': 150, 'USD/CHF': 0.88, 'AUD/USD': 0.66, 'USD/CAD': 1.37, 'NZD/USD': 0.6, 'EUR/GBP': 0.85 };
const BASE_PRICES = { BTC: 91000, ETH: 3300, SOL: 190, BNB: 640, XRP: 2.3, ADA: 0.9, DOGE: 0.38, AAPL: 232, TSLA: 355, NVDA: 140, MSFT: 430, AMZN: 210 };

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Fake market for the demo mode (DEMO=true): smooth cycles + noise, so MA crossovers happen
 * every few dozen candles. Pure random data for previewing the dashboard without any keys or network.
 */
export class DemoMarket {
  constructor(asset) {
    const seed = hash(asset.id);
    this.a = seed;
    this.phase = (seed % 628) / 100;
    const base = asset.type === 'forex'
      ? FOREX_PRICES[asset.symbol] || 1 + (seed % 100) / 100
      : BASE_PRICES[asset.symbol.split('/')[0]] || 50 + (seed % 400);
    this.base = base;
    this.vol = asset.type === 'forex' ? 0.15 : 1; // currencies move far less than crypto
    this.price = base;
    this.i = 0;
  }

  #rand() {
    this.a |= 0; this.a = (this.a + 0x6d2b79f5) | 0;
    let t = Math.imul(this.a ^ (this.a >>> 15), 1 | this.a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  #gauss() { return Math.sqrt(-2 * Math.log(this.#rand() || 1e-12)) * Math.cos(2 * Math.PI * this.#rand()); }

  next(timestamp) {
    this.i++;
    const v = this.vol;
    const target = this.base * (1 + v * (0.035 * Math.sin(this.i / 9 + this.phase) + 0.02 * Math.sin(this.i / 31 + this.phase * 2)));
    const open = this.price;
    const close = Math.max(0.0001, open + (target - open) * 0.3 + open * v * 0.0025 * this.#gauss());
    const wick = Math.abs(this.#gauss()) * v * 0.0012 * open;
    this.price = close;
    return {
      timestamp, open, close,
      high: Math.max(open, close) + wick * this.#rand(),
      low: Math.min(open, close) - wick * this.#rand(),
      volume: 100 + this.#rand() * 50,
      closed: true,
    };
  }

  /** `n` candles ending one timeframe before now. */
  history(n, timeframe) {
    const tf = timeframeToMs(timeframe);
    const end = Math.floor(Date.now() / tf) * tf - tf;
    const out = [];
    for (let k = n - 1; k >= 0; k--) out.push(this.next(end - k * tf));
    return out;
  }
}

/** Same interface as the real feeds; emits a new fake candle every `intervalMs`. */
export class DemoFeed {
  constructor(asset, timeframe, market, lastTs, intervalMs = 1800) {
    this.asset = asset;
    this.symbolName = asset.id;
    this.tfMs = timeframeToMs(timeframe);
    this.market = market;
    this.lastTs = lastTs;
    this.intervalMs = intervalMs;
    this.klineCallbacks = [];
    this.tickCallbacks = [];
    this.refreshMs = 5000;
    this.tickTimer = null;
    this.timer = null;
    this.connectedAt = null;
    this.lastMessageAt = null;
    this.isAlive = false;
  }

  onKline(cb) { this.klineCallbacks.push(cb); }
  onReconnect() {}
  onTick(cb) { this.tickCallbacks.push(cb); }
  setRefreshMs(ms) {
    this.refreshMs = Math.max(500, ms);
    if (this.timer) this.#startTicks();
  }
  clearCallbacks() { this.klineCallbacks = []; this.tickCallbacks = []; }

  #startTicks() {
    clearInterval(this.tickTimer);
    this.tickTimer = setInterval(() => {
      const price = this.market.price * (1 + (Math.random() - 0.5) * 0.001);
      this.lastMessageAt = Date.now();
      this.tickCallbacks.forEach(cb => cb(price, Date.now()));
    }, this.refreshMs);
  }
  setLastTs() {}
  ping() {}
  forceReconnect() {}

  getHealth() {
    return {
      symbol: this.symbolName,
      connected: this.isAlive,
      lastMessageAt: this.lastMessageAt,
      lastCandleAt: this.lastMessageAt,
      uptimeSeconds: this.connectedAt ? Math.floor((Date.now() - this.connectedAt) / 1000) : 0,
      reconnectAttempts: 0,
      kind: 'demo',
      lastError: null,
      marketClosed: false,
    };
  }

  start() {
    if (this.timer) return;
    this.isAlive = true;
    this.connectedAt = Date.now();
    this.lastMessageAt = Date.now();
    this.#startTicks();
    this.timer = setInterval(() => {
      this.lastTs += this.tfMs;
      this.lastMessageAt = Date.now();
      const candle = this.market.next(this.lastTs);
      this.klineCallbacks.forEach(cb => cb(candle, {}));
    }, this.intervalMs + Math.floor(Math.random() * 400));
  }

  stop() {
    clearInterval(this.timer);
    clearInterval(this.tickTimer);
    this.timer = null;
    this.isAlive = false;
  }
}
