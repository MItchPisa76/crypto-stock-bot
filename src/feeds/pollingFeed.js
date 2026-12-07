import logger from '../logger.js';
import { timeframeToMs } from '../utils/time.js';
import { fetchClosedCandles } from '../exchange/data.js';
import stocksExchange from '../exchange/stocks.js';
import { forexMarketOpen } from '../exchange/forex.js';
import { getVenue } from '../brokers/index.js';

/**
 * Candle feed for venues without a WebSocket client here (all ccxt exchanges except Binance,
 * Alpaca stocks and OANDA forex). It polls closed candles and emits each new one once.
 * Same interface as CryptoWebSocket so the Trader treats them alike.
 */
export class PollingFeed {
  constructor(asset, timeframe, { intervalMs } = {}) {
    this.asset = asset;
    this.symbolName = asset.id;
    this.timeframe = timeframe;
    this.tfMs = timeframeToMs(timeframe);
    this.intervalMs = intervalMs || 5000;
    this.tickCallbacks = [];

    this.klineCallbacks = [];
    this.reconnectCallbacks = [];
    this.timer = null;
    this.busy = false;
    this.shouldRun = false;

    this.lastTs = 0;
    this.lastMessageAt = null;
    this.lastCandleAt = null;
    this.connectedAt = null;
    this.isAlive = false;
    this.errors = 0;
    this.lastOpenSeenAt = 0; // stocks: when the market was last seen open
    this.lastError = null; // { message, time }
    this.marketClosed = false;
    this.nextOpen = null; // stocks: when the market opens next (ms), from the Alpaca clock
  }

  onKline(cb) { this.klineCallbacks.push(cb); }
  onReconnect(cb) { this.reconnectCallbacks.push(cb); }
  onTick(cb) { this.tickCallbacks.push(cb); }
  clearCallbacks() { this.klineCallbacks = []; this.reconnectCallbacks = []; this.tickCallbacks = []; }

  /** Poll faster or slower. Never below 3 s: REST endpoints rate-limit (Alpaca: 200 calls/min). */
  setRefreshMs(ms) {
    this.intervalMs = Math.max(3000, ms);
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = setInterval(() => this.#tick(), this.intervalMs);
    }
  }

  /** Tell the feed which candle the caller already has (set after bootstrap). */
  setLastTs(ts) { this.lastTs = Math.max(this.lastTs, ts || 0); }

  getHealth() {
    return {
      symbol: this.symbolName,
      connected: this.isAlive,
      lastMessageAt: this.lastMessageAt,
      lastCandleAt: this.lastCandleAt,
      uptimeSeconds: this.connectedAt ? Math.floor((Date.now() - this.connectedAt) / 1000) : 0,
      reconnectAttempts: this.errors,
      kind: 'polling',
      intervalMs: this.intervalMs,
      lastError: this.lastError,
      marketClosed: this.marketClosed,
      nextOpen: this.marketClosed ? this.nextOpen : null,
    };
  }

  start() {
    if (this.shouldRun) return;
    this.shouldRun = true;
    this.connectedAt = Date.now();
    logger.info(`[FEED ${this.symbolName}] polling every ${Math.round(this.intervalMs / 1000)}s (${this.timeframe})`);
    this.timer = setInterval(() => this.#tick(), this.intervalMs);
    this.#tick();
  }

  stop() {
    this.shouldRun = false;
    clearInterval(this.timer);
    this.timer = null;
    this.isAlive = false;
  }

  forceReconnect(reason = 'manual') {
    logger.warn(`[FEED ${this.symbolName}] forcing refresh (${reason})`);
    this.#tick();
  }

  ping() { /* nothing to ping */ }

  /** Stocks and forex only poll while the market is open (plus 15 min after the close to catch the last bar). */
  async #isActive() {
    if (this.asset.type === 'crypto') return true;
    let isOpen;
    const broker = getVenue(this.asset.venue);
    if (this.asset.type === 'forex') isOpen = forexMarketOpen();
    else {
      const clock = broker ? await broker.clock(this.asset) : await stocksExchange.getClock();
      isOpen = clock.isOpen;
      const next = typeof clock.nextOpen === 'number' ? clock.nextOpen : Date.parse(clock.nextOpen);
      this.nextOpen = Number.isFinite(next) ? next : null;
    }
    if (isOpen) this.lastOpenSeenAt = Date.now();
    return isOpen || Date.now() - this.lastOpenSeenAt < 15 * 60_000;
  }

  async #tick() {
    if (!this.shouldRun || this.busy) return;
    this.busy = true;
    try {
      const active = await this.#isActive();
      const wasDown = !this.isAlive && this.lastMessageAt !== null;
      this.marketClosed = !active;
      if (!active) {
        this.isAlive = true; // market closed: nothing to do, but the feed is healthy
        this.lastMessageAt = Date.now();
        return;
      }

      const all = await fetchClosedCandles(this.asset, this.timeframe, {
        limit: 10,
        since: this.lastTs ? this.lastTs + 1 : undefined,
        includeForming: true,
      });
      const candles = all.filter(c => c.timestamp + this.tfMs <= Date.now());
      const forming = all.find(c => c.timestamp + this.tfMs > Date.now());
      this.isAlive = true;
      this.errors = 0;
      this.lastError = null;
      this.lastMessageAt = Date.now();
      if (wasDown) this.reconnectCallbacks.forEach(cb => { try { cb(); } catch { /* ignore */ } });

      const livePrice = forming ? forming.close : candles.length ? candles[candles.length - 1].close : null
      if (livePrice > 0) this.tickCallbacks.forEach(cb => { try { cb(livePrice, Date.now()); } catch { /* ignore */ } })

      const fresh = candles.filter(c => c.timestamp > this.lastTs).sort((a, b) => a.timestamp - b.timestamp);
      fresh.forEach((candle, i) => {
        this.lastTs = candle.timestamp;
        this.lastCandleAt = Date.now();
        // only the newest candle is allowed to trigger trades; older ones just update data
        const meta = { quiet: i < fresh.length - 1 };
        for (const cb of this.klineCallbacks) {
          try { cb({ ...candle, closed: true }, meta); } catch (err) {
            logger.error(`[FEED ${this.symbolName}] callback error: ${err.message}`);
          }
        }
      });
    } catch (err) {
      this.errors++;
      this.isAlive = false;
      this.lastError = { message: err.message, time: Date.now() };
      if (this.errors === 1 || this.errors % 10 === 0) {
        logger.error(`[FEED ${this.symbolName}] poll failed (${this.errors}x): ${err.message}`);
      }
    } finally {
      this.busy = false;
    }
  }
}

export default PollingFeed;
