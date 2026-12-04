import { SMA, RSI } from 'technicalindicators';
import config from './config.js';
import logger from './logger.js';
import { getSettings } from './settings.js';
import cryptoExchange from './exchange/crypto.js';
import { CryptoWebSocket } from './exchange/cryptoWs.js';
import { smaCrossSignal } from './strategy/smaCross.js';
import PaperExecutor from './executor/paper.js';
import { RiskManager } from './risk/riskManager.js';

const MAX_CLOSES = 200;
const MAX_HISTORY = 100;

function timeframeToMs(tf) {
  const m = /^(\d+)([mhd])$/.exec(tf);
  if (!m) return 5 * 60_000;
  const n = parseInt(m[1], 10);
  return n * { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2]];
}

function computeIndicators(closes) {
  const { fastPeriod, slowPeriod } = config.strategy;
  const f = SMA.calculate({ period: fastPeriod, values: closes });
  const s = SMA.calculate({ period: slowPeriod, values: closes });
  const r = RSI.calculate({ period: 14, values: closes });
  return {
    smaFast: f[f.length - 1] ?? null,
    smaSlow: s[s.length - 1] ?? null,
    rsi: r[r.length - 1] ?? null,
  };
}

/**
 * Orchestrates N symbols: market data -> strategy -> (behavior) -> risk -> executor.
 * Shared by the terminal bot (index.js) and the dashboard server (server.js).
 */
export class Trader {
  constructor({
    symbols = config.crypto.symbols,
    timeframe = config.crypto.timeframe,
    executor = new PaperExecutor(),
    risk = new RiskManager(),
  } = {}) {
    this.symbols = symbols;
    this.timeframe = timeframe;
    this.tfMs = timeframeToMs(timeframe);
    this.executor = executor;
    this.risk = risk;

    this.running = false;
    this.state = {}; // per symbol
    this.pending = new Map();
    this.pendingSeq = 0;
    this.listeners = [];
    this.equityHistory = [];

    for (const s of symbols) {
      this.state[s] = {
        closes: [],
        ws: null,
        lastSignal: 'hold',
        lastPrice: 0,
        lastCandleTime: null,
        lastTs: 0,
        priceHistory: [],
      };
    }
  }

  onUpdate(cb) {
    this.listeners.push(cb);
    return () => { this.listeners = this.listeners.filter(l => l !== cb); };
  }

  #emit() {
    for (const cb of this.listeners) {
      try { cb(); } catch (err) { logger.error(`listener error: ${err.message}`); }
    }
  }

  // ---------- lifecycle ----------

  async start() {
    if (this.running) return;
    for (const symbol of this.symbols) {
      await this.#bootstrap(symbol);
    }
    for (const symbol of this.symbols) {
      const st = this.state[symbol];
      const ws = new CryptoWebSocket(symbol, this.timeframe);
      ws.onKline((candle) => this.handleCandle(symbol, candle));
      ws.onReconnect(() => this.#backfill(symbol).catch(err => logger.error(`backfill ${symbol}: ${err.message}`)));
      ws.start();
      st.ws = ws;
    }
    this.running = true;
    this.equityHistory.push({ time: Date.now(), equity: this.executor.getEquity() });
    logger.info(`Trader started | ${this.symbols.join(', ')} ${this.timeframe} | behavior=${getSettings().behavior} leverage=${getSettings().leverage}x`);
    this.#emit();
  }

  stop() {
    if (!this.running) return;
    for (const st of Object.values(this.state)) {
      if (st.ws) {
        st.ws.clearCallbacks();
        st.ws.stop();
        st.ws = null;
      }
    }
    this.running = false;
    logger.info('Trader stopped (open positions, if any, stay open and keep their paper stop-loss rules on restart)');
    this.#emit();
  }

  /** Called periodically: ping sockets and force-reconnect stale ones. */
  heartbeat(staleMs = 12 * 60_000) {
    const now = Date.now();
    for (const [symbol, st] of Object.entries(this.state)) {
      if (!st.ws) continue;
      const h = st.ws.getHealth();
      if (h.lastMessageAt && now - h.lastMessageAt > staleMs) {
        logger.warn(`[${symbol}] no data for ${Math.round((now - h.lastMessageAt) / 60000)} min`);
        st.ws.forceReconnect('stale stream');
      }
      st.ws.ping();
    }
  }

  // ---------- data ----------

  async #fetchClosed(symbol, limit) {
    const candles = await cryptoExchange.fetchOHLCV(symbol, this.timeframe, limit);
    const now = Date.now();
    // drop the candle that is still forming
    return candles.filter(c => c.timestamp + this.tfMs <= now);
  }

  async #bootstrap(symbol) {
    const st = this.state[symbol];
    const candles = await this.#fetchClosed(symbol, 150);
    st.closes = candles.map(c => c.close).slice(-MAX_CLOSES);
    st.lastTs = candles.length ? candles[candles.length - 1].timestamp : 0;
    st.priceHistory = [];
    for (let i = 0; i < st.closes.length; i++) {
      const slice = st.closes.slice(0, i + 1);
      const ind = slice.length >= config.strategy.slowPeriod ? computeIndicators(slice) : { smaFast: null, smaSlow: null, rsi: null };
      st.priceHistory.push({ time: candles[candles.length - st.closes.length + i].timestamp, price: st.closes[i], ...ind });
    }
    st.priceHistory = st.priceHistory.slice(-MAX_HISTORY);
    if (st.closes.length) st.lastPrice = st.closes[st.closes.length - 1];
    logger.info(`[${symbol}] loaded ${st.closes.length} historical candles`);
  }

  /** After a reconnect, replay candles missed while offline. */
  async #backfill(symbol) {
    const st = this.state[symbol];
    const candles = (await this.#fetchClosed(symbol, 50)).filter(c => c.timestamp > st.lastTs);
    if (!candles.length) return;
    logger.warn(`[${symbol}] backfilling ${candles.length} missed candle(s)`);
    candles.forEach((c, i) => this.handleCandle(symbol, c, { quiet: i < candles.length - 1 }));
  }

  // ---------- core ----------

  /**
   * @param quiet  when true, update data/stops but do not act on the signal
   *               (used for older candles replayed during backfill)
   */
  handleCandle(symbol, candle, { quiet = false } = {}) {
    const st = this.state[symbol];
    if (!st || candle.timestamp <= st.lastTs) return; // dedupe
    st.lastTs = candle.timestamp;
    st.closes.push(candle.close);
    if (st.closes.length > MAX_CLOSES) st.closes.shift();
    st.lastPrice = candle.close;
    st.lastCandleTime = candle.timestamp;

    // stop-loss / take-profit / liquidation first
    this.executor.markToMarket(symbol, candle);
    const equity = this.executor.getEquity();
    this.risk.update(equity, candle.timestamp);

    const ind = computeIndicators(st.closes);
    st.priceHistory.push({ time: candle.timestamp, price: candle.close, ...ind });
    if (st.priceHistory.length > MAX_HISTORY) st.priceHistory.shift();

    this.#expirePending();

    st.lastSignal = quiet ? 'hold' : smaCrossSignal(st.closes);
    if (st.lastSignal !== 'hold') this.#onSignal(symbol, st.lastSignal, candle.close);

    const eq = this.executor.getEquity();
    this.equityHistory.push({ time: Date.now(), equity: eq });
    if (this.equityHistory.length > MAX_HISTORY) this.equityHistory.shift();

    logger.info(
      `[CANDLE ${symbol}] ${new Date(candle.timestamp).toISOString()} close ${candle.close.toFixed(2)} | ` +
      `signal ${st.lastSignal.toUpperCase()} | equity ${eq.toFixed(2)}${this.risk.halted ? ' | HALTED' : ''}`
    );
    this.#emit();
  }

  #onSignal(symbol, side, price) {
    const behavior = getSettings().behavior;
    const pos = this.executor.getPosition(symbol);

    if (side === 'buy' && pos) return;
    if (side === 'sell' && !pos) return;

    if (side === 'buy') {
      const check = this.risk.canOpen(this.executor.openCount());
      if (!check.ok) {
        logger.warn(`[RISK] BUY ${symbol} skipped: ${check.reason}`);
        return;
      }
    }

    if (behavior === 'signals') {
      logger.info(`[SIGNAL ONLY] ${side.toUpperCase()} ${symbol} @ ${price.toFixed(4)}`);
      return;
    }
    if (behavior === 'auto') {
      this.#execute(side, symbol, price);
      return;
    }
    // approve
    for (const p of this.pending.values()) {
      if (p.symbol === symbol && p.side === side) return; // already waiting
    }
    const id = String(++this.pendingSeq);
    const order = {
      id, symbol, side, price,
      createdAt: Date.now(),
      expiresAt: Date.now() + config.risk.pendingTtlMs,
    };
    this.pending.set(id, order);
    logger.info(`[APPROVAL NEEDED] #${id} ${side.toUpperCase()} ${symbol} @ ${price.toFixed(4)} (expires in ${Math.round(config.risk.pendingTtlMs / 60000)} min)`);
  }

  #expirePending() {
    const now = Date.now();
    for (const [id, p] of this.pending) {
      if (p.expiresAt <= now) {
        this.pending.delete(id);
        logger.info(`[APPROVAL] #${id} ${p.side} ${p.symbol} expired`);
      }
    }
  }

  #execute(side, symbol, price) {
    if (side === 'sell') return this.executor.close(symbol, price, 'signal');

    const { leverage } = getSettings();
    const equity = this.executor.getEquity();
    const qty = this.risk.sizeFor({ equity, cash: this.executor.cash, price, leverage });
    if (qty <= 0) {
      logger.warn(`[RISK] BUY ${symbol}: computed size is 0`);
      return null;
    }
    return this.executor.open(symbol, price, {
      qty,
      leverage,
      stopLossPct: config.risk.stopLossPct,
      takeProfitPct: config.risk.takeProfitPct,
    });
  }

  approve(id) {
    const p = this.pending.get(String(id));
    if (!p) throw new Error('Pending order not found (maybe expired)');
    this.pending.delete(p.id);

    const price = this.state[p.symbol].lastPrice || p.price;
    const pos = this.executor.getPosition(p.symbol);
    if (p.side === 'buy') {
      if (pos) throw new Error('Position already open');
      const check = this.risk.canOpen(this.executor.openCount());
      if (!check.ok) throw new Error(`Risk check failed: ${check.reason}`);
    } else if (!pos) {
      throw new Error('No open position to sell');
    }
    this.#execute(p.side, p.symbol, price);
    this.#emit();
    return { ...p, executedAt: price };
  }

  reject(id) {
    const ok = this.pending.delete(String(id));
    if (!ok) throw new Error('Pending order not found');
    this.#emit();
  }

  /** Manual kill switch: close everything and halt new entries. */
  panic() {
    for (const symbol of Object.keys(this.executor.positions)) {
      this.executor.close(symbol, this.state[symbol]?.lastPrice || this.executor.lastPrices[symbol], 'panic');
    }
    this.risk.halt('manual', 'Panic button');
    this.pending.clear();
    this.#emit();
  }

  // ---------- status ----------

  getStatus(primary = this.symbols[0]) {
    const stats = this.executor.getStats();
    const settings = getSettings();
    const st = this.state[primary];
    const last = st.priceHistory[st.priceHistory.length - 1] || {};
    const health = st.ws ? st.ws.getHealth() : { connected: false, uptimeSeconds: 0 };

    return {
      running: this.running,
      connected: health.connected,
      uptime: health.uptimeSeconds,
      symbol: primary,
      timeframe: this.timeframe,
      lastPrice: st.lastPrice,
      lastSignal: st.lastSignal,
      lastCandleTime: st.lastCandleTime,
      equity: stats.equity,
      cash: stats.cash,
      openPositions: stats.openPositions,
      totalTrades: stats.totalTrades,
      winRatePct: stats.winRatePct,
      realizedPnl: stats.realizedPnl,
      mode: config.mode,
      smaFast: last.smaFast,
      smaSlow: last.smaSlow,
      rsi: last.rsi,
      priceHistory: st.priceHistory.slice(-80),
      equityHistory: this.equityHistory.slice(-80),
      // new fields (ignored by the old dashboard, usable by the new one)
      behavior: settings.behavior,
      leverage: settings.leverage,
      leverageCeiling: settings.leverageCeiling,
      risk: this.risk.getState(),
      pending: [...this.pending.values()],
      positions: Object.values(this.executor.positions),
      symbols: this.symbols.map(s => ({
        symbol: s,
        lastPrice: this.state[s].lastPrice,
        lastSignal: this.state[s].lastSignal,
        connected: this.state[s].ws ? this.state[s].ws.getHealth().connected : false,
      })),
    };
  }
}

export default Trader;
