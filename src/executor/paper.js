import config from '../config.js';
import logger from '../logger.js';

/**
 * Paper executor (long-only) with:
 *  - fractional quantities
 *  - fees + slippage
 *  - optional leverage (margin model, isolated) with liquidation
 *  - stop-loss / take-profit checked on every candle (stop first = conservative)
 *  - mark-to-market equity (the old version valued positions at entry price)
 */
class PaperExecutor {
  constructor(startingEquity = config.risk.startingEquity, opts = {}) {
    this.startingEquity = startingEquity;
    this.cash = startingEquity;
    this.feePct = opts.feePct ?? config.risk.feePct;
    this.slippagePct = opts.slippagePct ?? config.risk.slippagePct;
    this.positions = {};
    this.lastPrices = {};
    this.trades = [];
  }

  getPosition(symbol) {
    return this.positions[symbol] || null;
  }

  openCount() {
    return Object.keys(this.positions).length;
  }

  /** Open a long. Returns the position or null if it could not be opened. */
  open(symbol, price, { qty, leverage = 1, stopLossPct = 0, takeProfitPct = 0, time = Date.now() }) {
    if (this.positions[symbol]) return null;
    if (!(qty > 0) || !(price > 0)) return null;

    const lev = Math.max(1, leverage);
    const fill = price * (1 + this.slippagePct);

    // shrink the order if margin + fee would exceed available cash
    const maxQty = this.cash / (fill * (1 / lev + this.feePct));
    qty = Math.min(qty, maxQty);
    if (!(qty > 0)) return null;

    const notional = qty * fill;
    const margin = notional / lev;
    const fee = notional * this.feePct;
    this.cash -= margin + fee;

    const pos = {
      symbol,
      qty,
      entry: fill,
      margin,
      leverage: lev,
      entryFee: fee,
      stop: stopLossPct > 0 ? fill * (1 - stopLossPct) : null,
      takeProfit: takeProfitPct > 0 ? fill * (1 + takeProfitPct) : null,
      // isolated-margin liquidation (small buffer for maintenance margin)
      liquidation: lev > 1 ? fill * (1 - 1 / lev + 0.005) : null,
      openedAt: time,
    };
    this.positions[symbol] = pos;
    this.lastPrices[symbol] = price;

    this.trades.push({ side: 'buy', symbol, price: fill, qty, leverage: lev, fee, time });
    logger.info(
      `[PAPER] BUY ${qty.toFixed(6)} ${symbol} @ ${fill.toFixed(4)} x${lev} | ` +
      `stop ${pos.stop?.toFixed(4) ?? '-'} tp ${pos.takeProfit?.toFixed(4) ?? '-'} | cash ${this.cash.toFixed(2)}`
    );
    return pos;
  }

  /** Close a long at `price` (slippage applied) or at an exact fill when `exact` is true. */
  close(symbol, price, reason = 'signal', { exact = false, time = Date.now() } = {}) {
    const pos = this.positions[symbol];
    if (!pos) return null;

    const fill = exact ? price : price * (1 - this.slippagePct);
    const notional = pos.qty * fill;
    const fee = notional * this.feePct;

    let pnl;
    if (reason === 'liquidation') {
      pnl = -pos.margin - pos.entryFee; // margin is lost, nothing comes back
    } else {
      const gross = (fill - pos.entry) * pos.qty;
      this.cash += pos.margin + gross - fee;
      pnl = gross - fee - pos.entryFee;
    }

    delete this.positions[symbol];
    this.lastPrices[symbol] = price;

    const trade = { side: 'sell', symbol, price: fill, qty: pos.qty, pnl, reason, fee, time };
    this.trades.push(trade);
    logger.info(
      `[PAPER] SELL (${reason}) ${pos.qty.toFixed(6)} ${symbol} @ ${fill.toFixed(4)} | ` +
      `PnL ${pnl.toFixed(2)} | cash ${this.cash.toFixed(2)}`
    );
    return trade;
  }

  /**
   * Update the mark price from a candle and trigger liquidation / stop / take-profit.
   * Returns the closing trade if one was triggered.
   */
  markToMarket(symbol, candle) {
    this.lastPrices[symbol] = candle.close;
    const pos = this.positions[symbol];
    if (!pos) return null;

    if (pos.liquidation && candle.low <= pos.liquidation) {
      return this.close(symbol, pos.liquidation, 'liquidation', { exact: true, time: candle.timestamp });
    }
    if (pos.stop && candle.low <= pos.stop) {
      return this.close(symbol, pos.stop, 'stop-loss', { time: candle.timestamp });
    }
    if (pos.takeProfit && candle.high >= pos.takeProfit) {
      return this.close(symbol, pos.takeProfit, 'take-profit', { time: candle.timestamp });
    }
    return null;
  }

  getEquity() {
    let equity = this.cash;
    for (const [symbol, pos] of Object.entries(this.positions)) {
      const last = this.lastPrices[symbol] ?? pos.entry;
      equity += pos.margin + (last - pos.entry) * pos.qty;
    }
    return equity;
  }

  getStats() {
    const closed = this.trades.filter(t => t.side === 'sell');
    const wins = closed.filter(t => t.pnl > 0).length;
    return {
      equity: this.getEquity(),
      cash: this.cash,
      openPositions: this.openCount(),
      totalTrades: this.trades.length,
      closedTrades: closed.length,
      winRatePct: closed.length ? (wins / closed.length) * 100 : 0,
      realizedPnl: closed.reduce((s, t) => s + t.pnl, 0),
    };
  }
}

export default PaperExecutor;
