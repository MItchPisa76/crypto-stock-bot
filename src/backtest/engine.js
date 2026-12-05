import { smaCrossSignal } from '../strategy/smaCross.js';
import logger from '../logger.js';

export class BacktestEngine {
  constructor({
    initialCapital = 10_000,
    commission = 0.001,
    positionSizePct = 0.95,
  } = {}) {
    this.initialCapital = initialCapital;
    this.commission = commission;
    this.positionSizePct = positionSizePct;
    this.reset();
  }

  reset() {
    this.cash = this.initialCapital;
    this.position = null;
    this.equityCurve = [];
    this.trades = [];
    this.currentEquity = this.initialCapital;
  }

  run(candles) {
    this.reset();

    if (!candles || candles.length < 30) {
      throw new Error('Need at least 30 candles for a meaningful backtest');
    }

    const closes = [];

    for (let i = 0; i < candles.length; i++) {
      const candle = candles[i];
      closes.push(candle.close);
      if (closes.length > 150) closes.shift();

      const signal = smaCrossSignal(closes, undefined, { inPosition: !!this.position });
      this.#processSignal(signal, candle);

      this.currentEquity = this.#calculateEquity(candle.close);
      this.equityCurve.push({
        timestamp: candle.timestamp,
        equity: this.currentEquity,
        close: candle.close,
      });
    }

    if (this.position) {
      this.#closePosition(candles[candles.length - 1], 'end-of-backtest');
    }

    return this.getResults();
  }

  #processSignal(signal, candle) {
    const price = candle.close;
    if (signal === 'buy' && !this.position) {
      this.#openPosition(price, candle.timestamp);
    }
    if (signal === 'sell' && this.position) {
      this.#closePosition(candle, 'signal');
    }
  }

  #openPosition(price, timestamp) {
    const cashToUse = this.cash * this.positionSizePct;
    const commissionCost = cashToUse * this.commission;
    const qty = (cashToUse - commissionCost) / price;
    if (qty <= 0) return;

    this.cash -= (qty * price) + commissionCost;
    this.position = { qty, entryPrice: price, entryTime: timestamp };
  }

  #closePosition(candle, reason) {
    if (!this.position) return;
    const price = candle.close;
    const proceeds = this.position.qty * price;
    const commissionCost = proceeds * this.commission;
    const netProceeds = proceeds - commissionCost;
    const pnl = netProceeds - (this.position.qty * this.position.entryPrice);
    const pnlPct = (price / this.position.entryPrice - 1) * 100;

    this.cash += netProceeds;
    this.trades.push({
      entryTime: this.position.entryTime,
      exitTime: candle.timestamp,
      entryPrice: this.position.entryPrice,
      exitPrice: price,
      qty: this.position.qty,
      pnl,
      pnlPct,
      reason,
    });
    this.position = null;
  }

  #calculateEquity(currentPrice) {
    let equity = this.cash;
    if (this.position) equity += this.position.qty * currentPrice;
    return equity;
  }

  getResults() {
    const finalEquity = this.currentEquity;
    const totalReturn = (finalEquity / this.initialCapital - 1) * 100;

    let peak = this.initialCapital;
    let maxDrawdown = 0;
    for (const point of this.equityCurve) {
      if (point.equity > peak) peak = point.equity;
      const dd = (peak - point.equity) / peak;
      if (dd > maxDrawdown) maxDrawdown = dd;
    }

    const winningTrades = this.trades.filter(t => t.pnl > 0);
    const losingTrades = this.trades.filter(t => t.pnl <= 0);
    const winRate = this.trades.length ? (winningTrades.length / this.trades.length) * 100 : 0;
    const avgWin = winningTrades.length ? winningTrades.reduce((s, t) => s + t.pnl, 0) / winningTrades.length : 0;
    const avgLoss = losingTrades.length ? losingTrades.reduce((s, t) => s + t.pnl, 0) / losingTrades.length : 0;
    const profitFactor = Math.abs(avgLoss) > 0 ? (avgWin * winningTrades.length) / (Math.abs(avgLoss) * losingTrades.length) : null;

    return {
      initialCapital: this.initialCapital,
      finalEquity,
      totalReturnPct: totalReturn,
      maxDrawdownPct: maxDrawdown * 100,
      totalTrades: this.trades.length,
      winRatePct: winRate,
      avgWin,
      avgLoss,
      profitFactor,
      trades: this.trades,
      equityCurve: this.equityCurve,
    };
  }
}
