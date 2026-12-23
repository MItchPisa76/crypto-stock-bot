import config from '../config.js';
import logger from '../logger.js';
import { dayKey } from '../utils/tz.js';

// limits that apply to the whole account (not per asset)
export const PORTFOLIO_KEYS = ['maxDailyLossPct', 'maxDrawdownPct', 'maxOpenPositions', 'maxGroupExposurePct'];

/**
 * Portfolio-level risk rules: position sizing, daily loss limit (in your time zone),
 * max drawdown kill switch, max concurrent positions, max exposure per asset group.
 */
export class RiskManager {
  constructor(opts = {}) {
    this.cfg = { ...config.risk, ...opts };
    this.tz = opts.timezone || config.timezone || 'UTC';
    this.peakEquity = this.cfg.startingEquity;
    this.dayKey = null;
    this.dayStartEquity = this.cfg.startingEquity;
    this.halted = false;
    this.haltReason = null;
  }

  /** Apply new limits (e.g. runtime settings) without resetting the risk state. */
  configure(patch = {}) {
    for (const k of PORTFOLIO_KEYS) {
      if (patch[k] !== undefined) this.cfg[k] = patch[k];
    }
  }

  /** Call on every equity update. Tracks day start, peak and kill switch. */
  update(equity, now = Date.now()) {
    const key = dayKey(now, this.tz); // your local day, so the limit resets at your midnight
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

  /**
   * Clear a halt. With `equity` (a resume by you), the peak and the day's starting value restart
   * from it: otherwise the very next price update would find the same drawdown or daily loss and
   * halt again. Without it (the automatic new-day reset) the peak is kept.
   */
  resume({ equity } = {}) {
    this.halted = false;
    this.haltReason = null;
    if (Number.isFinite(equity) && equity > 0) {
      this.peakEquity = equity;
      this.dayStartEquity = equity;
    }
    logger.warn(`[RISK] Trading resumed${Number.isFinite(equity) ? ` (limits now measured from ${equity.toFixed(2)})` : ''}`);
  }

  canOpen(openPositions, maxOpenPositions = this.cfg.maxOpenPositions) {
    if (this.halted) return { ok: false, reason: `halted (${this.haltReason})` };
    if (openPositions >= maxOpenPositions) {
      return { ok: false, reason: `max open positions (${maxOpenPositions})` };
    }
    return { ok: true };
  }

  /**
   * Position size (base-asset quantity, fractional) such that hitting the stop loses about
   * riskPerTradePct of equity INCLUDING slippage on both fills and the fee on both sides.
   * Then capped by: maxPositionPct of equity as margin (notional = margin x leverage), the cash
   * available, `groupRoom` (value still allowed for this asset group, notional) and `orderRoom` (the most one
   * buy may be worth, notional).
   *
   * Returns { qty, limitedBy: 'risk'|'cap'|'cash'|'group'|'order', riskPct, intendedRiskPct, notional, stopLossPct }.
   * riskPct is what a stop-out would really cost, as a share of equity (lower than intended when a cap binds).
   */
  sizeDetail({ equity, cash, price, leverage = 1, feePct = 0, slippagePct = 0, groupRoom = Infinity, orderRoom = Infinity, ...overrides }) {
    const { riskPerTradePct, stopLossPct, maxPositionPct } = { ...this.cfg, ...overrides };
    const lev = Math.max(1, leverage);
    const fill = price * (1 + slippagePct);
    const exit = fill * (1 - stopLossPct) * (1 - slippagePct);
    const lossPerUnit = fill - exit + feePct * (fill + exit);
    const none = { qty: 0, limitedBy: 'cash', riskPct: 0, intendedRiskPct: riskPerTradePct, notional: 0, stopLossPct };
    if (!(price > 0) || !(equity > 0) || !(lossPerUnit > 0)) return none;

    const options = [
      ['risk', (equity * riskPerTradePct) / lossPerUnit],
      ['cap', (equity * maxPositionPct * lev) / fill],
      ['cash', Math.max(0, cash) / (fill * (1 / lev + feePct))], // the executor needs margin + fee in cash
      ['group', Math.max(0, groupRoom) / fill],
      ['order', Math.max(0, orderRoom) / fill], // the most one buy may be worth (LIVE_MAX_ORDER, or the amount chosen for paper)
    ];
    let [limitedBy, qty] = options[0];
    for (const [k, q] of options.slice(1)) if (q < qty - 1e-12) { limitedBy = k; qty = q; }
    if (!(qty > 0)) return { ...none, limitedBy };
    return { qty, limitedBy, riskPct: (qty * lossPerUnit) / equity, intendedRiskPct: riskPerTradePct, notional: qty * fill, stopLossPct };
  }

  /** Quantity only (see sizeDetail). */
  sizeFor(args) {
    return this.sizeDetail(args).qty;
  }

  snapshot() {
    return { peakEquity: this.peakEquity, dayKey: this.dayKey, dayStartEquity: this.dayStartEquity, halted: this.halted, haltReason: this.haltReason };
  }

  /**
   * The paper account was replaced (a fresh account): measure the daily loss and the drawdown from `equity`
   * from now on. A halt stays as it is (it also blocks real buys); only Resume clears it.
   */
  rebase(equity) {
    this.peakEquity = equity;
    this.dayStartEquity = equity;
  }

  /**
   * The account value changed without a trade (part of the paper money was reset): the drawdown and today's loss stay
   * the same percentage, so the change neither halts trading nor gives new room.
   */
  rescale(before, after) {
    if (!(before > 0 && after > 0)) return this.rebase(after);
    this.peakEquity *= after / before;
    this.dayStartEquity *= after / before;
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
      timezone: this.tz,
    };
  }
}
