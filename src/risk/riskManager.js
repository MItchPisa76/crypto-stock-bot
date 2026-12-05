import config from '../config.js';
import logger from '../logger.js';

/**
 * Portfolio-level risk rules: position sizing, daily loss limit,
 * max drawdown kill switch, max concurrent positions.
 */
export class RiskManager {
  constructor(opts = {}) {
    this.cfg = { ...config.risk, ...opts };
    this.peakEquity = this.cfg.startingEquity;
    this.dayKey = null;
    this.dayStartEquity = this.cfg.startingEquity;
    this.halted = false;
    this.haltReason = null;
  }

  /** Apply new limits (e.g. runtime settings) without resetting the risk state. */
  configure(patch = {}) {
    for (const k of ['maxDailyLossPct', 'maxDrawdownPct', 'maxOpenPositions']) {
      if (patch[k] !== undefined) this.cfg[k] = patch[k];
    }
  }

  /** Call on every equity update. Tracks day start, peak and kill switch. */
  update(equity, now = Date.now()) {
    const key = new Date(now).toISOString().slice(0, 10); // UTC day
    if (key !== this.dayKey) {
      this.dayKey = key;
      this.dayStartEquity = equity;
      // a new day clears a daily-loss halt, never a drawdown halt
      if (this.halted && this.haltReason === 'daily-loss') this.resume();
    }
    if (equity > this.peakEquity) this.peakEquity = equity;

    const dayLoss = (this.dayStartEquity - equity) / this.dayStartEquity;
    const drawdown = (this.peakEquity - equity) / this.peakEquity;

    if (!this.halted && this.cfg.maxDailyLossPct > 0 && dayLoss >= this.cfg.maxDailyLossPct) {
      this.halt('daily-loss', `Daily loss ${(dayLoss * 100).toFixed(2)}% >= limit`);
    }
    if (!this.halted && this.cfg.maxDrawdownPct > 0 && drawdown >= this.cfg.maxDrawdownPct) {
      this.halt('max-drawdown', `Drawdown ${(drawdown * 100).toFixed(2)}% >= limit`);
    }
  }

  halt(reason, msg) {
    this.halted = true;
    this.haltReason = reason;
    logger.error(`[RISK] TRADING HALTED (${reason}): ${msg}`);
  }

  resume() {
    this.halted = false;
    this.haltReason = null;
    logger.warn('[RISK] Trading resumed');
  }

  canOpen(openPositions, maxOpenPositions = this.cfg.maxOpenPositions) {
    if (this.halted) return { ok: false, reason: `halted (${this.haltReason})` };
    if (openPositions >= maxOpenPositions) {
      return { ok: false, reason: `max open positions (${maxOpenPositions})` };
    }
    return { ok: true };
  }

  /**
   * Position size (base-asset quantity, fractional) such that hitting the
   * stop loses ~riskPerTradePct of equity, capped by maxPositionPct of equity
   * as margin (notional = margin * leverage).
   */
  sizeFor({ equity, cash, price, leverage = 1, ...overrides }) {
    const { riskPerTradePct, stopLossPct, maxPositionPct } = { ...this.cfg, ...overrides };
    const riskAmount = equity * riskPerTradePct;
    const qtyByRisk = riskAmount / (price * stopLossPct);
    const maxNotional = Math.min(equity * maxPositionPct, cash) * leverage;
    const qtyByCap = maxNotional / price;
    const qty = Math.min(qtyByRisk, qtyByCap);
    return qty > 0 ? qty : 0;
  }

  snapshot() {
    return { peakEquity: this.peakEquity, dayKey: this.dayKey, dayStartEquity: this.dayStartEquity, halted: this.halted, haltReason: this.haltReason };
  }

  restore(s = {}) {
    if (Number.isFinite(s.peakEquity)) this.peakEquity = s.peakEquity;
    if (Number.isFinite(s.dayStartEquity)) this.dayStartEquity = s.dayStartEquity;
    if (typeof s.dayKey === 'string') this.dayKey = s.dayKey;
    this.halted = !!s.halted;
    this.haltReason = s.halted ? s.haltReason || 'manual' : null;
  }

  getState() {
    return {
      halted: this.halted,
      haltReason: this.haltReason,
      peakEquity: this.peakEquity,
      dayStartEquity: this.dayStartEquity,
    };
  }
}
