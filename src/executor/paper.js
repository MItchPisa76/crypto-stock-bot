import config from '../config.js';
import logger from '../logger.js';
import { steppedTrail } from '../risk/stops.js';
import { commissionFee, regulatorySellFee } from '../fees.js';
import { restoreWallet, splitStart, walletRate } from './wallet.js';
import { closingFields } from '../strategy/tradeSignals.js';

/**
 * Paper executor (long, and short when a plugin allows it: `open(..., { short: true })`) with:
 *  - fractional quantities
 *  - fees + slippage + half the real bid/ask spread on each fill when it is known (`costs` on positions and trades;
 *    spread and slippage are already inside the fill price, so they are never taken from the cash again) (plus sell-only regulatory fees for stocks)
 *  - optional leverage (margin model, isolated) with liquidation
 *  - stop-loss / take-profit checked on every candle (stop first = conservative)
 *  - mark-to-market equity (the old version valued positions at entry price)
 *  - prices in the instrument currency, money (cash, margin, fees, profit) in the account currency:
 *    `fx` converts one unit of the instrument currency into account money (1 = same currency)
 *  - optional per-order commission model (brokers) and whole shares
 *  - short positions (pos.short = true): sold at the open, bought back at the close; the stop and the
 *    liquidation are ABOVE the entry, the take-profit below, the trailing stop follows the lowest price.
 *    Trades keep side 'buy' = entry and 'sell' = exit (so statistics and saved files stay the same) and carry short: true.
 *  - an optional second cash in the other main currency (wallet.js): a position with `wallet` pays from it and is
 *    paid back into it, all its amounts in that currency
 */
/** The trailing stop (TRAILING_STOP_PCT) has passed the fixed stop: it is the one that sells now. */
const trailingActive = (pos) => pos.trailStop > 0 && (!(pos.stop > 0) || (pos.short ? pos.trailStop < pos.stop : pos.trailStop > pos.stop));

class PaperExecutor {
  constructor(startingEquity = config.risk.startingEquity, opts = {}) {
    this.startingEquity = startingEquity;
    this.cash = startingEquity;
    this.wallet = null; // the second cash (wallet.js), null = one cash
    this.shelf = null; // the money, positions and trades of a currency that is switched off (currencyShelf.js)
    this.configuredStart = null; // STARTING_EQUITY, while a chosen amount replaces it (startFresh)
    this.feePct = opts.feePct ?? config.risk.feePct;
    this.slippagePct = opts.slippagePct ?? config.risk.slippagePct;
    this.log = opts.logger ?? logger; // a twin account (live-twin plugin) passes a quiet logger: its trades are not the paper account's
    this.positions = {};
    this.lastPrices = {};
    this.trades = [];
    this.spreadOf = () => null; // symbol -> the real bid/ask spread now, a fraction of the price (set by the trader and the backtester; null = not known)
    this.fxOf = () => null; // symbol -> current rate (set by the trader for cross-currency assets)
    // after a statistics reset getStats() counts only the trades from position statsFrom in the list on
    // (the list only grows); statsSince is when that was, for the dashboard
    this.statsFrom = 0;
    this.statsSince = null;
  }

  /** Rate in use now for a position: the latest known, else the one at entry. */
  #fx(symbol, pos) {
    if (pos?.wallet) return pos.fx ?? 1; // 1 = already in the money of its own cash
    const r = this.fxOf(symbol);
    return r > 0 ? r : pos?.fx ?? 1;
  }

  /** How far from the price a fill lands, as a fraction: the slippage plus half the spread (buy at the ask, sell at the bid). */
  fillGap(symbol) { return this.slippagePct + this.#halfSpread(symbol); }

  #halfSpread(symbol) {
    const s = this.spreadOf(symbol);
    return s > 0 ? s / 2 : 0;
  }

  /** What the spread and the slippage of one fill cost at `price`, in the account currency (spreadPct null = not known). */
  #costs(symbol, price, qty, fx) {
    const spreadPct = this.spreadOf(symbol) ?? null;
    return { spreadPct, spread: spreadPct === null ? null : qty * price * this.#halfSpread(symbol) * fx, slippage: qty * price * this.slippagePct * fx };
  }

  /** What the spread and slippage of selling the position now at `price` would cost. null without a position or price. */
  exitCostsAt(symbol, price) {
    const pos = this.positions[symbol];
    return pos && price > 0 ? this.#costs(symbol, price, pos.qty, this.#fx(symbol, pos)) : null;
  }

  /** The cash a position pays from and is paid into: the second one (wallet.js) or the account's own. Has `cash`. */
  #purse(wallet) {
    return wallet && this.wallet?.ccy === wallet ? this.wallet : this;
  }

  getPosition(symbol) {
    return this.positions[symbol] || null;
  }

  openCount() {
    return Object.keys(this.positions).length;
  }

  /** Open a long (or a short with `short: true`). Returns the position or null if it could not be opened. */
  open(symbol, price, { qty, leverage = 1, stopLossPct = 0, takeProfitPct = 0, trailingStopPct = 0, takeProfitRunPct = 0, feePct = this.feePct, sellFees = null, commission = null, fx = 1, ccy = null, wholeShares = false, short = false, time = Date.now(), openedBy = null, wallet = null }) {
    const purse = this.#purse(wallet);
    if (this.positions[symbol]) return null;
    if (!(qty > 0) || !(price > 0) || !(fx > 0)) return null;

    const lev = Math.max(1, leverage);
    const gap = this.fillGap(symbol);
    const fill = short ? price * (1 - gap) : price * (1 + gap); // a short sells first
    const cost = (q) => ((q * fill) / lev + q * fill * feePct + commissionFee(q, fill, commission) + (short && sellFees ? regulatorySellFee(q, fill, sellFees) : 0)) * fx;

    // shrink the order if margin + fees would exceed available cash
    const maxQty = Math.max(0, purse.cash - commissionFee(1, fill, commission) * fx) / (fill * fx * (1 / lev + feePct));
    qty = Math.min(qty, maxQty);
    if (wholeShares) qty = Math.floor(qty + 1e-9);
    while (qty > 0 && cost(qty) > purse.cash + 1e-9) qty = wholeShares ? qty - 1 : qty * 0.999;
    if (!(qty > 0)) return null;

    const notional = qty * fill;
    const margin = (notional * fx) / lev;
    // a short pays the sell-only regulatory fees when it opens (that is its sale); a long pays them when it closes
    const fee = (notional * feePct + commissionFee(qty, fill, commission) + (short && sellFees ? regulatorySellFee(qty, fill, sellFees) : 0)) * fx;
    purse.cash -= margin + fee;
    const costs = this.#costs(symbol, price, qty, fx);

    const sign = short ? -1 : 1; // levels below the entry for a long are above it for a short
    const pos = {
      symbol,
      ...(short ? { short: true } : {}),
      ...(purse === this ? {} : { wallet }),
      qty,
      entry: fill,
      margin,
      leverage: lev,
      entryFee: fee,
      costs,
      feePct,
      sellFees,
      commission,
      fx,
      ccy,
      trailingStopPct,
      highest: fill,
      lowest: fill, // lowest price since the buy (shown in the Orbit view)
      stop: stopLossPct > 0 ? fill * (1 - sign * stopLossPct) : null,
      takeProfit: takeProfitPct > 0 ? fill * (1 + sign * takeProfitPct) : null,
      // > 0: at the take-profit, keep the position while the price rises and sell on the first drop of this size
      // from the high reached since (never below the take-profit price); 0 = sell at the take-profit
      takeProfitRunPct: takeProfitPct > 0 && takeProfitRunPct > 0 ? takeProfitRunPct : 0,
      runHigh: null, // highest price since the take-profit was reached (null = not reached yet); a short uses runLow
      ...(short ? { runLow: null } : {}),
      // isolated-margin liquidation (small buffer for maintenance margin); a short always has one, because
      // its loss has no limit: at 1x it is lost when the price about doubles
      liquidation: short ? fill * (1 + 1 / lev - 0.005) : lev > 1 ? fill * (1 - 1 / lev + 0.005) : null,
      openedAt: time,
      ...(openedBy ? { openedBy } : {}), // how it was opened (display only, src/strategy/tradeSignals.js)
    };
    // trailing stop level, moved in TRAIL_STEP steps like the real-money desk's exchange stop
    if (trailingStopPct > 0) pos.trailStop = steppedTrail(pos);
    this.positions[symbol] = pos;
    this.lastPrices[symbol] = price;

    this.trades.push({ side: 'buy', symbol, price: fill, qty, leverage: lev, fee, costs, ...(short ? { short: true } : {}), ...(ccy ? { ccy, fx } : {}), ...this.#walletFields(pos), time, at: Date.now() }); // time = candle, at = clock
    this.log.info(
      `[PAPER] ${short ? 'SHORT' : 'BUY'} ${qty.toFixed(6)} ${symbol} @ ${fill.toFixed(4)} x${lev} | ` +
      `stop ${pos.stop?.toFixed(4) ?? '-'} tp ${pos.takeProfit?.toFixed(4) ?? '-'} | cash ${purse.cash.toFixed(2)}`
    );
    return pos;
  }

  /** What a trade of the second cash keeps: which one, and its rate then (the statistics add up in account money). */
  #walletFields(pos) {
    return pos.wallet ? { wallet: pos.wallet, walletFx: walletRate(this, pos.wallet) } : {};
  }

  /** The fees of closing `pos` at fill price `fill`, in the account currency (same rules as close()). */
  #sellFee(pos, fill, fx) {
    return (pos.qty * fill * (pos.feePct ?? this.feePct)
      + (pos.sellFees && !pos.short ? regulatorySellFee(pos.qty, fill, pos.sellFees) : 0) // a short paid them at the open
      + commissionFee(pos.qty, fill, pos.commission)) * fx;
  }

  /**
   * Remember when the trailing stop of `symbol` first took over (display only: the charts, Orbit and Portfolio
   * table mark it). `by` = what started it ('Trailing stop' = TRAILING_STOP_PCT, or a signal's name). Kept once.
   */
  markTrailing(symbol, time = Date.now(), by = 'Trailing stop') {
    const pos = this.positions[symbol];
    if (!pos || pos.trailingSince) return false;
    pos.trailingSince = Number.isFinite(time) ? time : Date.now();
    pos.trailingBy = by;
    return true;
  }

  /**
   * Move the stop of `symbol` to `price`, only closer to the price: up for a long, down for a short, and never
   * past the last price (that would sell at once). Returns true when the stop moved.
   * `by` = { signal, note }: the signal that moved it (display only: the positions list and the closed trade).
   */
  tightenStop(symbol, price, by = null) {
    const pos = this.positions[symbol];
    const last = this.lastPrices[symbol];
    if (!pos || !(price > 0) || !(last > 0)) return false;
    if (pos.short ? price <= last : price >= last) return false;
    if (pos.stop > 0 && (pos.short ? price >= pos.stop : price <= pos.stop)) return false;
    pos.stop = price;
    if (by?.signal) pos.stopBy = { signal: by.signal, note: by.note || by.signal };
    return true;
  }

  /** What selling the position now at `price` would cost in fees (slippage applied, like close()). null without a position or price. */
  sellFeeAt(symbol, price) {
    const pos = this.positions[symbol];
    if (!pos || !(price > 0)) return null;
    return this.#sellFee(pos, this.#exitFill(pos, price), this.#fx(symbol, pos));
  }

  /** Slippage and half the spread on an exit: a long sells below the price, a short buys back above it. */
  #exitFill(pos, price) { return price * (1 + (pos.short ? 1 : -1) * this.fillGap(pos.symbol)); }

  /** Profit before fees of `pos` at fill `fill` (account currency): a short gains when the price falls. */
  #gross(pos, fill, fx) {
    const move = fill * fx - pos.entry * (pos.fx ?? 1);
    return pos.qty * (pos.short ? -move : move);
  }

  /**
   * The price at which selling now would cover the buy and sell fees (and slippage): profit 0 after costs.
   * Found by bisection with the same fee rules as close(). null without a position. Shown in the Orbit view.
   */
  breakEven(symbol) {
    const pos = this.positions[symbol];
    if (!pos) return null;
    const fx = this.#fx(symbol, pos);
    const net = (price) => {
      const fill = this.#exitFill(pos, price);
      return this.#gross(pos, fill, fx) - this.#sellFee(pos, fill, fx) - pos.entryFee;
    };
    if (pos.short) { // the highest price at which buying back still covers the costs
      let lo = pos.entry * 0.2;
      let hi = pos.entry;
      if (net(lo) < 0) return null;
      for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        if (net(mid) >= 0) lo = mid; else hi = mid;
      }
      return lo;
    }
    let lo = pos.entry * 0.5;
    let hi = pos.entry * 3;
    if (net(hi) < 0) return null; // fees larger than any sensible gain
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (net(mid) >= 0) hi = mid; else lo = mid;
    }
    return hi;
  }

  /** Close a position at `price` (slippage applied) or at an exact fill when `exact` is true. */
  close(symbol, price, reason = 'signal', { exact = false, time = Date.now(), why = null } = {}) {
    const pos = this.positions[symbol];
    if (!pos) return null;

    const fill = exact ? price : this.#exitFill(pos, price);
    const fx = this.#fx(symbol, pos);
    const fee = this.#sellFee(pos, fill, fx);
    const costs = exact ? null : this.#costs(symbol, price, pos.qty, fx);
    const purse = this.#purse(pos.wallet);

    let pnl;
    if (reason === 'liquidation') {
      pnl = -pos.margin - pos.entryFee; // margin is lost, nothing comes back
    } else {
      const gross = this.#gross(pos, fill, fx);
      purse.cash += pos.margin + gross - fee;
      pnl = gross - fee - pos.entryFee;
    }

    delete this.positions[symbol];
    this.lastPrices[symbol] = price;

    // which signal sold it (`why`), or moved the stop it hit: the same fields as a backtest trade (signal, signalNote)
    const by = why?.signal ? why : reason === 'stop-loss' ? pos.stopBy : null;
    const trade = { side: 'sell', symbol, price: fill, qty: pos.qty, pnl, reason, fee, ...(costs ? { costs } : {}), ...(pos.short ? { short: true } : {}), ...(pos.ccy ? { ccy: pos.ccy, fx } : {}), ...(by ? { signal: by.signal, signalNote: by.note } : {}), ...closingFields(pos), ...this.#walletFields(pos), time, at: Date.now() };
    this.trades.push(trade);
    this.log.info(
      `[PAPER] ${pos.short ? 'COVER' : 'SELL'} (${reason}) ${pos.qty.toFixed(6)} ${symbol} @ ${fill.toFixed(4)} | ` +
      `PnL ${pnl.toFixed(2)} | cash ${purse.cash.toFixed(2)}`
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
    if (pos.short) return this.#markShort(symbol, pos, candle);

    if (pos.liquidation && candle.low <= pos.liquidation) {
      return this.close(symbol, pos.liquidation, 'liquidation', { exact: true, time: candle.timestamp });
    }

    // effective stop = the higher of the fixed stop and the trailing stop
    // (the trailing stop only reacts to highs from PREVIOUS candles, so a candle's own
    //  high never stops it out on the same bar - conservative about unknown intra-candle order)
    let stop = pos.stop;
    let reason = 'stop-loss';
    if (pos.trailingStopPct > 0 && pos.trailStop === undefined) pos.trailStop = steppedTrail(pos); // saved before the steps
    if (pos.trailStop > 0 && (stop === null || pos.trailStop > stop)) { stop = pos.trailStop; reason = 'trailing-stop'; }
    // letting a profit run past the take-profit: same rule as the trailing stop (highs from previous
    // candles only), with the take-profit price as the floor
    if (pos.runHigh !== null && pos.runHigh !== undefined) {
      const run = Math.max(pos.takeProfit, pos.runHigh * (1 - pos.takeProfitRunPct));
      if (stop === null || run >= stop) { stop = run; reason = 'take-profit-run'; }
    }

    if (stop && candle.low <= stop) {
      // a gap below the stop fills at the open, not at the stop price
      const fill = Math.min(stop, candle.open ?? stop);
      return this.close(symbol, fill, reason, { time: candle.timestamp });
    }
    if (pos.takeProfit && candle.high >= pos.takeProfit && pos.takeProfitRunPct > 0) {
      // reached: hold on while it keeps rising; from the next price on, a drop sells
      if (pos.runHigh === null || pos.runHigh === undefined) this.log.info(`[PAPER] ${symbol} reached the take-profit ${pos.takeProfit.toFixed(4)}: letting it run until it drops ${(pos.takeProfitRunPct * 100).toFixed(2)}%`);
      pos.runHigh = Math.max(pos.runHigh ?? 0, candle.high);
    } else if (pos.takeProfit && candle.high >= pos.takeProfit) {
      const fill = Math.max(pos.takeProfit, candle.open ?? pos.takeProfit);
      return this.close(symbol, fill, 'take-profit', { time: candle.timestamp });
    }
    pos.highest = Math.max(pos.highest, candle.high);
    pos.lowest = Math.min(pos.lowest ?? pos.entry, candle.low ?? candle.close);
    if (pos.trailingStopPct > 0) pos.trailStop = steppedTrail(pos); // used from the next candle on, as before
    if (trailingActive(pos)) this.markTrailing(symbol, candle.timestamp, 'Trailing stop');
    return null;
  }

  /**
   * markToMarket for a short, the mirror of a long: liquidation, stop, trailing stop and the let-it-run
   * level are above the price and hit by the candle's HIGH; the take-profit is below and hit by its LOW.
   * The trailing stop only follows lows from PREVIOUS candles, as for a long.
   */
  #markShort(symbol, pos, candle) {
    const high = candle.high ?? candle.close;
    const low = candle.low ?? candle.close;
    if (pos.liquidation && high >= pos.liquidation) {
      return this.close(symbol, pos.liquidation, 'liquidation', { exact: true, time: candle.timestamp });
    }
    let stop = pos.stop;
    let reason = 'stop-loss';
    if (pos.trailingStopPct > 0 && pos.trailStop === undefined) pos.trailStop = steppedTrail(pos); // saved before the steps
    if (pos.trailStop > 0 && (stop === null || pos.trailStop < stop)) { stop = pos.trailStop; reason = 'trailing-stop'; }
    if (pos.runLow !== null && pos.runLow !== undefined) {
      const run = Math.min(pos.takeProfit, pos.runLow * (1 + pos.takeProfitRunPct));
      if (stop === null || run <= stop) { stop = run; reason = 'take-profit-run'; }
    }
    if (stop && high >= stop) {
      const fill = Math.max(stop, candle.open ?? stop); // a gap above the stop fills at the open
      return this.close(symbol, fill, reason, { time: candle.timestamp });
    }
    if (pos.takeProfit && low <= pos.takeProfit && pos.takeProfitRunPct > 0) {
      if (pos.runLow === null || pos.runLow === undefined) this.log.info(`[PAPER] ${symbol} short reached the take-profit ${pos.takeProfit.toFixed(4)}: letting it run until it rises ${(pos.takeProfitRunPct * 100).toFixed(2)}%`);
      pos.runLow = Math.min(pos.runLow ?? Infinity, low);
    } else if (pos.takeProfit && low <= pos.takeProfit) {
      const fill = Math.min(pos.takeProfit, candle.open ?? pos.takeProfit);
      return this.close(symbol, fill, 'take-profit', { time: candle.timestamp });
    }
    pos.highest = Math.max(pos.highest, high);
    pos.lowest = Math.min(pos.lowest ?? pos.entry, low);
    if (pos.trailingStopPct > 0) pos.trailStop = steppedTrail(pos); // used from the next candle on, as before
    if (trailingActive(pos)) this.markTrailing(symbol, candle.timestamp, 'Trailing stop');
    return null;
  }

  /** The whole account's value, in account money. */
  getEquity() {
    const own = this.equityOf(null);
    return this.wallet ? own + this.equityOf(this.wallet.ccy) * this.wallet.rate : own;
  }

  /** The value of one cash and the positions that trade from it, in its own money (`null` = the account's own cash). */
  equityOf(wallet) {
    let equity = this.#purse(wallet).cash;
    for (const pos of Object.values(this.positions)) {
      if ((pos.wallet ?? null) !== wallet) continue;
      equity += this.positionValue(pos);
    }
    return equity;
  }

  /** What an open position is worth now, in the money of its cash: its margin and its profit before the sell fee. */
  positionValue(pos) {
    return pos.margin + this.#gross(pos, this.lastPrices[pos.symbol] ?? pos.entry, this.#fx(pos.symbol, pos));
  }

  /** Count the statistics (trades, win rate, realized profit, fees) from now on; the trades themselves stay. */
  resetStats(time = Date.now()) {
    this.statsFrom = this.trades.length;
    this.statsSince = time;
  }

  /** The amount the profit since the start is measured from; the configured one is remembered while another is used. */
  setStart(amount) {
    if (amount === this.startingEquity) return;
    const configured = this.configuredStart ?? this.startingEquity;
    this.configuredStart = amount === configured ? null : configured; // back to the configured amount = nothing to remember
    this.startingEquity = amount;
  }

  /**
   * Start the paper account again: the starting cash, no positions, no trades. Last prices are kept.
   * `amount` (optional) = a new starting cash chosen by the user. `configuredStart` remembers the
   * STARTING_EQUITY it replaced, so a restart keeps the chosen amount until STARTING_EQUITY itself changes.
   */
  startFresh(amount) {
    if (Number.isFinite(amount) && amount > 0) this.setStart(amount);
    this.cash = this.startingEquity;
    splitStart(this);
    this.positions = {};
    this.trades = [];
    this.statsFrom = 0;
    this.statsSince = null;
  }

  /** Everything needed to rebuild the account after a restart. */
  snapshot() {
    return {
      startingEquity: this.startingEquity,
      cash: this.cash,
      positions: this.positions,
      lastPrices: this.lastPrices,
      trades: this.trades,
      ...(this.statsSince ? { statsFrom: this.statsFrom, statsSince: this.statsSince } : {}), // only after a statistics reset
      ...(this.configuredStart != null ? { configuredStart: this.configuredStart } : {}), // only after an amount was chosen
      ...(this.wallet ? { wallet: this.wallet } : {}), // only with a second cash
      ...(this.shelf ? { shelf: this.shelf } : {}), // only while a currency is switched off
    };
  }

  restore(s = {}) {
    if (Number.isFinite(s.startingEquity)) this.startingEquity = s.startingEquity;
    this.configuredStart = Number.isFinite(s.configuredStart) ? s.configuredStart : null;
    if (Number.isFinite(s.cash)) this.cash = s.cash;
    if (s.positions && typeof s.positions === 'object') this.positions = s.positions;
    if (s.lastPrices && typeof s.lastPrices === 'object') this.lastPrices = s.lastPrices;
    if (Array.isArray(s.trades)) this.trades = s.trades;
    this.shelf = s.shelf && typeof s.shelf === 'object' ? s.shelf : null;
    restoreWallet(this, s.wallet, config.account.currency);
    const reset = Number.isInteger(s.statsFrom) && s.statsFrom >= 0 && s.statsFrom <= this.trades.length;
    this.statsFrom = reset ? s.statsFrom : 0;
    this.statsSince = reset && Number.isFinite(s.statsSince) ? s.statsSince : null;
  }

  getStats() {
    const counted = this.trades.slice(this.statsFrom); // after a statistics reset only the later trades count
    const closed = counted.filter(t => t.side === 'sell');
    const wins = closed.filter(t => t.pnl > 0).length;
    return {
      equity: this.getEquity(),
      cash: this.cash + (this.wallet ? this.wallet.cash * this.wallet.rate : 0),
      openPositions: this.openCount(),
      totalTrades: counted.length,
      closedTrades: closed.length,
      winRatePct: closed.length ? (wins / closed.length) * 100 : 0,
      realizedPnl: closed.reduce((s, t) => s + t.pnl * (t.walletFx ?? 1), 0),
      feesPaid: counted.reduce((s, t) => s + (t.fee || 0) * (t.walletFx ?? 1), 0),
    };
  }
}

export default PaperExecutor;
