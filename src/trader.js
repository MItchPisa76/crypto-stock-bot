import { SMA, EMA, RSI } from 'technicalindicators';
import config from './config.js';
import logger from './logger.js';
import { getSettings } from './settings.js';
import { parseAssets, getAssetParams } from './assets.js';
import { fetchClosedCandles } from './exchange/data.js';
import { createFeed } from './feeds/index.js';
import { DemoFeed, DemoMarket } from './feeds/demoFeed.js';
import { crossoverSignal, warmupCandles } from './strategy/crossover.js';
import PaperExecutor from './executor/paper.js';
import { RiskManager } from './risk/riskManager.js';
import { timeframeToMs } from './utils/time.js';

const MAX_HISTORY = 200;

function computeIndicators(closes, strategy) {
  const MA = strategy.type === 'ema' ? EMA : SMA;
  const f = MA.calculate({ period: strategy.fastPeriod, values: closes });
  const s = MA.calculate({ period: strategy.slowPeriod, values: closes });
  const r = RSI.calculate({ period: strategy.rsiPeriod || 14, values: closes });
  return {
    smaFast: f[f.length - 1] ?? null,
    smaSlow: s[s.length - 1] ?? null,
    rsi: r[r.length - 1] ?? null,
  };
}

/**
 * Orchestrates N assets (crypto on any ccxt exchange + Alpaca stocks):
 * market data -> strategy -> (behavior) -> risk -> executor.
 * Shared by the terminal bot (index.js) and the dashboard server (server.js).
 */
export class Trader {
  constructor({
    assets = parseAssets(),
    executor = new PaperExecutor(),
    risk = new RiskManager(),
    demo = config.demo,
  } = {}) {
    this.demo = demo;
    this.assets = assets;
    this.symbols = assets.map(a => a.id); // asset ids, e.g. "binance:BTC/USDT"
    this.timeframe = config.crypto.timeframe; // default label; each asset has its own in state[id].timeframe
    this.executor = executor;
    this.risk = risk;

    this.running = false;
    this.state = {};
    this.pending = new Map();
    this.pendingSeq = 0;
    this.listeners = [];
    this.equityHistory = [];

    for (const asset of assets) {
      const params = getAssetParams(asset);
      this.state[asset.id] = {
        asset,
        timeframe: params.timeframe,
        tfMs: timeframeToMs(params.timeframe),
        feed: null,
        market: demo ? new DemoMarket(asset) : null,
        error: null,
        closes: [],
        lastSignal: 'hold',
        lastPrice: 0,
        lastCandleTime: null,
        lastTs: 0,
        candleCount: 0,
        cooldownUntil: 0,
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

    // one broken asset (bad symbol, missing Alpaca keys, exchange down) must not stop the others
    for (const asset of this.assets) {
      const st = this.state[asset.id];
      st.error = null;
      try {
        await this.#bootstrap(asset.id);
      } catch (err) {
        st.error = err.message;
        logger.error(`[${asset.id}] disabled: ${err.message}`);
      }
    }
    const ok = this.assets.filter(a => !this.state[a.id].error);
    if (!ok.length) throw new Error('No asset could be started - check the log for the reasons');

    for (const asset of ok) {
      const st = this.state[asset.id];
      const feed = this.demo ? new DemoFeed(asset, st.timeframe, st.market, st.lastTs) : createFeed(asset, st.timeframe);
      feed.setLastTs?.(st.lastTs);
      feed.onKline((candle, meta = {}) => this.handleCandle(asset.id, candle, { quiet: !!meta.quiet }));
      feed.onReconnect(() => this.#backfill(asset.id).catch(err => logger.error(`backfill ${asset.id}: ${err.message}`)));
      feed.start();
      st.feed = feed;
    }

    this.running = true;
    this.equityHistory.push({ time: Date.now(), equity: this.executor.getEquity() });
    const s = getSettings();
    logger.info(`Trader started | ${ok.map(a => a.id).join(', ')} | behavior=${s.behavior} leverage=${s.leverage}x`);
    this.#emit();
  }

  stop() {
    if (!this.running) return;
    for (const st of Object.values(this.state)) {
      if (st.feed) {
        st.feed.clearCallbacks();
        st.feed.stop();
        st.feed = null;
      }
    }
    this.running = false;
    logger.info('Trader stopped (open positions, if any, stay open in memory)');
    this.#emit();
  }

  /** Called periodically: ping sockets and refresh stale feeds. */
  heartbeat(staleMs = 12 * 60_000) {
    const now = Date.now();
    for (const [id, st] of Object.entries(this.state)) {
      if (!st.feed) continue;
      const h = st.feed.getHealth();
      const limit = Math.max(staleMs, st.tfMs * 3);
      if (h.lastMessageAt && now - h.lastMessageAt > limit) {
        logger.warn(`[${id}] no data for ${Math.round((now - h.lastMessageAt) / 60000)} min`);
        st.feed.forceReconnect('stale stream');
      }
      st.feed.ping();
    }
  }

  // ---------- data ----------

  async #bootstrap(id) {
    const st = this.state[id];
    const { strategy } = getAssetParams(st.asset);
    const need = Math.min(1000, Math.max(150, warmupCandles(strategy) * 3));
    const candles = this.demo
      ? st.market.history(need, st.timeframe)
      : await fetchClosedCandles(st.asset, st.timeframe, { limit: need });
    if (!candles.length) throw new Error('no candles returned (wrong symbol, or market closed with no recent data?)');

    st.closes = candles.map(c => c.close);
    st.lastTs = candles[candles.length - 1].timestamp;
    st.priceHistory = [];
    const histStart = Math.max(0, candles.length - MAX_HISTORY);
    for (let i = histStart; i < candles.length; i++) {
      const slice = st.closes.slice(0, i + 1);
      const ind = slice.length >= strategy.slowPeriod ? computeIndicators(slice, strategy) : { smaFast: null, smaSlow: null, rsi: null };
      st.priceHistory.push({ time: candles[i].timestamp, price: st.closes[i], ...ind });
    }
    st.lastPrice = st.closes[st.closes.length - 1];
    logger.info(`[${id}] loaded ${st.closes.length} historical candles (${st.timeframe})`);
  }

  /** After a reconnect, replay candles missed while offline. */
  async #backfill(id) {
    const st = this.state[id];
    const candles = await fetchClosedCandles(st.asset, st.timeframe, { limit: 50, since: st.lastTs + 1 });
    const fresh = candles.filter(c => c.timestamp > st.lastTs);
    if (!fresh.length) return;
    logger.warn(`[${id}] backfilling ${fresh.length} missed candle(s)`);
    fresh.forEach((c, i) => this.handleCandle(id, c, { quiet: i < fresh.length - 1 }));
  }

  // ---------- core ----------

  /**
   * @param quiet  when true, update data/stops but do not act on the signal
   *               (older candles replayed during backfill / catch-up)
   */
  handleCandle(id, candle, { quiet = false } = {}) {
    const st = this.state[id];
    if (!st || candle.timestamp <= st.lastTs) return; // dedupe
    const params = getAssetParams(st.asset);
    const maxCloses = Math.min(1500, Math.max(400, warmupCandles(params.strategy) * 4));

    st.lastTs = candle.timestamp;
    st.candleCount++;
    st.closes.push(candle.close);
    if (st.closes.length > maxCloses) st.closes.shift();
    st.lastPrice = candle.close;
    st.lastCandleTime = candle.timestamp;

    // stop-loss / take-profit / trailing / liquidation first
    const stopped = this.executor.markToMarket(id, candle);
    if (stopped) st.cooldownUntil = st.candleCount + params.strategy.cooldownCandles;

    this.risk.configure(params.risk);
    this.risk.update(this.executor.getEquity(), candle.timestamp);

    const ind = computeIndicators(st.closes, params.strategy);
    st.priceHistory.push({ time: candle.timestamp, price: candle.close, ...ind });
    if (st.priceHistory.length > MAX_HISTORY) st.priceHistory.shift();

    this.#expirePending();

    st.lastSignal = quiet
      ? 'hold'
      : crossoverSignal(st.closes, params.strategy, { inPosition: !!this.executor.getPosition(id) });
    if (st.lastSignal !== 'hold') this.#onSignal(id, st.lastSignal, candle.close, params);

    const eq = this.executor.getEquity();
    this.equityHistory.push({ time: Date.now(), equity: eq });
    if (this.equityHistory.length > MAX_HISTORY) this.equityHistory.shift();

    logger.info(
      `[CANDLE ${id}] ${new Date(candle.timestamp).toISOString()} close ${candle.close.toFixed(2)} | ` +
      `signal ${st.lastSignal.toUpperCase()} | equity ${eq.toFixed(2)}${this.risk.halted ? ' | HALTED' : ''}`
    );
    this.#emit();
  }

  #onSignal(id, side, price, params) {
    const st = this.state[id];
    const behavior = getSettings().behavior;
    const pos = this.executor.getPosition(id);

    if (side === 'buy' && pos) return;
    if (side === 'sell' && !pos) return;

    if (side === 'buy') {
      const check = this.risk.canOpen(this.executor.openCount(), params.risk.maxOpenPositions);
      if (!check.ok) {
        logger.warn(`[RISK] BUY ${id} skipped: ${check.reason}`);
        return;
      }
      if (st.candleCount < st.cooldownUntil) {
        logger.info(`[COOLDOWN] BUY ${id} skipped (${st.cooldownUntil - st.candleCount} candle(s) left)`);
        return;
      }
    }

    if (behavior === 'signals') {
      logger.info(`[SIGNAL ONLY] ${side.toUpperCase()} ${id} @ ${price.toFixed(4)}`);
      return;
    }
    if (behavior === 'auto') {
      this.#execute(side, id, price);
      return;
    }
    // approve
    for (const p of this.pending.values()) {
      if (p.symbol === id && p.side === side) return; // already waiting
    }
    const pid = String(++this.pendingSeq);
    this.pending.set(pid, {
      id: pid, symbol: id, side, price,
      createdAt: Date.now(),
      expiresAt: Date.now() + config.risk.pendingTtlMs,
    });
    logger.info(`[APPROVAL NEEDED] #${pid} ${side.toUpperCase()} ${id} @ ${price.toFixed(4)} (expires in ${Math.round(config.risk.pendingTtlMs / 60000)} min)`);
  }

  #expirePending() {
    const now = Date.now();
    for (const [pid, p] of this.pending) {
      if (p.expiresAt <= now) {
        this.pending.delete(pid);
        logger.info(`[APPROVAL] #${pid} ${p.side} ${p.symbol} expired`);
      }
    }
  }

  #execute(side, id, price) {
    const st = this.state[id];
    const params = getAssetParams(st.asset);

    if (side === 'sell') {
      const trade = this.executor.close(id, price, 'signal', { time: st.lastCandleTime ?? Date.now() });
      if (trade) st.cooldownUntil = st.candleCount + params.strategy.cooldownCandles;
      return trade;
    }

    // leverage is a crypto/futures-style setting; stocks always trade 1x
    const leverage = st.asset.type === 'stock' ? 1 : getSettings().leverage;
    const equity = this.executor.getEquity();
    const qty = this.risk.sizeFor({
      equity, cash: this.executor.cash, price, leverage,
      riskPerTradePct: params.risk.riskPerTradePct,
      stopLossPct: params.risk.stopLossPct,
      maxPositionPct: params.risk.maxPositionPct,
    });
    if (qty <= 0) {
      logger.warn(`[RISK] BUY ${id}: computed size is 0`);
      return null;
    }
    return this.executor.open(id, price, {
      qty,
      leverage,
      stopLossPct: params.risk.stopLossPct,
      takeProfitPct: params.risk.takeProfitPct,
      trailingStopPct: params.risk.trailingStopPct,
      feePct: params.risk.feePct,
      time: st.lastCandleTime ?? Date.now(),
    });
  }

  approve(pid) {
    const p = this.pending.get(String(pid));
    if (!p) throw new Error('Pending order not found (maybe expired)');
    this.pending.delete(p.id);

    const st = this.state[p.symbol];
    const price = st.lastPrice || p.price;
    const pos = this.executor.getPosition(p.symbol);
    if (p.side === 'buy') {
      if (pos) throw new Error('Position already open');
      const check = this.risk.canOpen(this.executor.openCount(), getAssetParams(st.asset).risk.maxOpenPositions);
      if (!check.ok) throw new Error(`Risk check failed: ${check.reason}`);
    } else if (!pos) {
      throw new Error('No open position to sell');
    }
    this.#execute(p.side, p.symbol, price);
    this.#emit();
    return { ...p, executedAt: price };
  }

  reject(pid) {
    if (!this.pending.delete(String(pid))) throw new Error('Pending order not found');
    this.#emit();
  }

  /** Close one position at the latest price (dashboard button). */
  closePosition(id) {
    const st = this.state[id];
    if (!st || !this.executor.getPosition(id)) throw new Error('No open position for this asset');
    const trade = this.executor.close(id, st.lastPrice, 'manual', { time: st.lastCandleTime ?? Date.now() });
    this.#emit();
    return trade;
  }

  /** Manual kill switch: close everything and halt new entries. */
  panic() {
    for (const id of Object.keys(this.executor.positions)) {
      this.executor.close(id, this.state[id]?.lastPrice || this.executor.lastPrices[id], 'panic', { time: this.state[id]?.lastCandleTime ?? Date.now() });
    }
    this.risk.halt('manual', 'Panic button');
    this.pending.clear();
    this.#emit();
  }

  // ---------- status ----------

  getStatus(primary) {
    primary = this.state[primary] ? primary : this.symbols[0];
    const stats = this.executor.getStats();
    const settings = getSettings();
    const st = this.state[primary];
    const last = st.priceHistory[st.priceHistory.length - 1] || {};
    const health = st.feed ? st.feed.getHealth() : { connected: false, uptimeSeconds: 0 };

    return {
      running: this.running,
      connected: health.connected,
      uptime: health.uptimeSeconds,
      symbol: primary,
      timeframe: st.timeframe,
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
      priceHistory: st.priceHistory.slice(-150),
      equityHistory: this.equityHistory.slice(-150),
      demo: this.demo,
      startingEquity: this.executor.startingEquity,
      limits: {
        maxDailyLossPct: this.risk.cfg.maxDailyLossPct,
        maxDrawdownPct: this.risk.cfg.maxDrawdownPct,
        maxOpenPositions: this.risk.cfg.maxOpenPositions,
      },
      // extra fields (ignored by the old dashboard, usable by a new one)
      behavior: settings.behavior,
      leverage: settings.leverage,
      leverageCeiling: settings.leverageCeiling,
      riskOverrides: settings.riskOverrides,
      riskLimits: settings.riskLimits,
      risk: this.risk.getState(),
      pending: [...this.pending.values()],
      positions: Object.values(this.executor.positions),
      symbols: this.symbols.map(id => {
        const s = this.state[id];
        return {
          symbol: id,
          type: s.asset.type,
          timeframe: s.timeframe,
          lastPrice: s.lastPrice,
          lastSignal: s.lastSignal,
          connected: s.feed ? s.feed.getHealth().connected : false,
          error: s.error,
        };
      }),
    };
  }
}

export default Trader;
