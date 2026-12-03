import logger from '../logger.js';

class PaperExecutor {
  constructor(startingEquity = 10000) {
    this.equity = startingEquity;
    this.cash = startingEquity;
    this.positions = {};
    this.trades = [];
  }

  getPosition(symbol) {
    return this.positions[symbol] || { qty: 0, avgPrice: 0 };
  }

  async execute(signal, symbol, price, qty = null) {
    const position = this.getPosition(symbol);

    if (signal === 'buy' && position.qty === 0) {
      const size = qty || Math.floor((this.cash * 0.95) / price);
      if (size <= 0) return;

      const cost = size * price;
      this.cash -= cost;
      this.positions[symbol] = { qty: size, avgPrice: price };

      this.trades.push({ side: 'buy', symbol, price, qty: size, time: Date.now() });
      logger.info(`[PAPER] BUY ${size} ${symbol} @ ${price.toFixed(4)} | Cash: ${this.cash.toFixed(2)}`);
    }

    if (signal === 'sell' && position.qty > 0) {
      const proceeds = position.qty * price;
      this.cash += proceeds;

      const pnl = (price - position.avgPrice) * position.qty;
      logger.info(`[PAPER] SELL ${position.qty} ${symbol} @ ${price.toFixed(4)} | PnL: ${pnl.toFixed(2)} | Cash: ${this.cash.toFixed(2)}`);

      this.trades.push({ side: 'sell', symbol, price, qty: position.qty, pnl, time: Date.now() });
      delete this.positions[symbol];
    }
  }

  getStats() {
    const openValue = Object.values(this.positions).reduce((sum, pos) => {
      return sum + pos.qty * pos.avgPrice;
    }, 0);

    return {
      equity: this.cash + openValue,
      cash: this.cash,
      openPositions: Object.keys(this.positions).length,
      totalTrades: this.trades.length,
    };
  }
}

export default PaperExecutor;
