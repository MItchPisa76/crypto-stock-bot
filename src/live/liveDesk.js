import config from '../config.js';
import logger from '../logger.js';
import { getBroker, hasLiveKeys, liveKeyNames } from './brokers.js';
import { getVenue } from '../brokers/index.js';
import { TRAIL_STEP, steppedTrail } from '../risk/stops.js';
import { closingFields } from '../strategy/tradeSignals.js';

const MOVE_STOP_EVERY_MS = 30_000; // trailing stop: at most one cancel + replace per asset every 30 s
const MOVE_STOP_MIN_STEP = TRAIL_STEP; // ...and only when it rises by at least 0.2% (paper uses the same steps)
const GAP_SELL = 0.015; // price this far below the stop with the stop still open: sell at market
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
const venueOf = (id) => String(id).split(':')[0];
// what the broker is asked about: the id without the venue ("BTC/USDT", "AAPL", "SAP@IBIS/EUR", "AAPL:xnas")
const marketOf = (asset) => asset.id.slice(asset.venue.length + 1);
const PLATFORM_NAMES = { ibkr: 'Interactive Brokers', saxo: 'Saxo', webull: 'Webull', binance: 'Binance', bybit: 'Bybit', okx: 'OKX', kraken: 'Kraken', coinbase: 'Coinbase', kucoin: 'KuCoin', bitget: 'Bitget', gate: 'Gate', alpaca: 'Alpaca', oanda: 'OANDA' };
export const platformName = (v) => PLATFORM_NAMES[v] || v.charAt(0).toUpperCase() + v.slice(1);
// a broker that can short says so (canShort) and has the two extra methods (src/brokers/interface.js)
export const canShortWith = (broker) => broker?.canShort === true && typeof broker.openShort === 'function' && typeof broker.cover === 'function';
// the broker calls that differ for a short get { short: true }; a long's calls stay exactly as they were
const sideOpt = (pos) => (pos.short ? [{ short: true }] : []);

/**
 * Real-money positions, separate from the paper account.
 * Rules that always apply: LIVE_TRADING=true, the platform switched to real money, the asset switched on, at most `maxOrder` per buy,
 * at most `maxPositions` open, no new buys after `maxDailyLoss` of realized losses today, spot only (1x),
 * and a stop order on the exchange for every position (if it cannot be placed, the position is sold again).
 * Take-profit and the trailing stop are handled by the bot while it runs. With `takeProfitRunPct` the take-profit
 * does not sell: the bot holds while the price rises, sells at market on a drop of that size from the high
 * (never below the take-profit) and raises the exchange stop to that level, like the trailing stop.
 * A short (`short()`, only with a broker that can short: `canShortWith`) is the mirror, like paper shorts: sold
 * first and bought back later, stop above the price, take-profit and trailing stop below it, the same caps and
 * limits. Its trades keep side 'buy' = entry and 'sell' = exit with short: true, as paper does.
 */
export class LiveDesk {
  constructor({ opts = config.live, brokerFor = getBroker, now = () => Date.now(), venueFor = getVenue } = {}) {
    this.opts = opts;
    this.brokerFor = brokerFor;
    this.venueFor = venueFor; // the platform objects (src/brokers/registry.js); tests pass their own
    this.now = now;
    this.assets = new Set(); // ids switched to real money
    this.venues = new Set(); // platforms switched to real money (Configuration, on the Settings tab); a second lock on top of the asset switch
    this.positions = {};
    this.trades = [];
    this.daily = { day: dayKey(now()), realized: 0 };
    this.errors = {}; // id -> { message, time }
    this.busy = new Set();
    this.lastPrices = {};
    this.lastStopMove = {};
    this.onChange = () => {};
  }

  // ---------- switch ----------

  /** Why a platform cannot be switched to real money right now, or null. */
  venueBlockedReason(venue) {
    if (!this.opts.enabled) return 'Real money is off. Add LIVE_TRADING=true to your .env file and restart.';
    if (venue === 'oanda') return 'Real money is not available for forex.';
    if (!hasLiveKeys(venue, this.opts.sandbox)) {
      const broker = this.venueFor(venue);
      if (broker) return `Add ${broker.liveKeys(this.opts.sandbox).missing.join(', ')} in the Configuration section of the Settings tab or in .env.`;
      const n = liveKeyNames(venue);
      return venue === 'alpaca' && this.opts.sandbox
        ? 'Add ALPACA_API_KEY and ALPACA_SECRET_KEY (paper account) in the Configuration section of the Settings tab or in .env.'
        : `Add ${n.key} and ${n.secret} in the Configuration section of the Settings tab or in .env.`;
    }
    // a venue may add its own veto (eToro: real money waits for the demo checks); it can never lift one of the above
    const veto = this.venueFor(venue)?.liveVeto?.(this.opts.sandbox);
    if (veto) return veto;
    return null;
  }

  /**
   * Why real CFDs and real shorts are not possible on a platform right now, or null. A lock on top of all the
   * others: LIVE_CFD=true, a platform that offers them (venue.liveCfd, eToro) and its own veto for them (eToro:
   * the demo CFD and short trades). Real money stays long and without CFDs while this gives a reason.
   */
  cfdBlockedReason(venue) {
    if (!this.opts.cfd) return 'Real CFDs and short positions are off. Add LIVE_CFD=true to your .env file and restart.';
    const v = this.venueFor(venue);
    if (v?.liveCfd !== true) return `${platformName(venue)} does not offer real CFDs or short positions through the bot.`;
    return v.liveVeto?.(this.opts.sandbox, { cfd: true }) || null;
  }

  /** May this real-money asset open a short (every lock, see cfdBlockedReason)? */
  allowsShort(asset) {
    return this.isLive(asset.id) && this.cfdBlockedReason(asset.venue) === null;
  }

  /** Why an asset cannot be switched to real money right now, or null. */
  blockedReason(asset) {
    if (asset.type === 'forex') return this.opts.enabled ? 'Real money is not available for forex.' : this.venueBlockedReason(asset.venue);
    const reason = this.venueBlockedReason(asset.venue);
    if (reason) return reason;
    const own = this.venueFor(asset.venue)?.assetVeto?.(asset); // a venue's veto for one asset (eToro: stocks in euro)
    if (own) return own;
    if (asset.type === 'cfd') { // CFD markets: only with every CFD lock open
      const cfd = this.cfdBlockedReason(asset.venue);
      if (cfd) return cfd;
    }
    if (!this.venues.has(asset.venue)) return `${platformName(asset.venue)} is set to paper. Switch it to real money in the Configuration section of the Settings tab first.`;
    return null;
  }

  isVenueLive(venue) { return this.venues.has(venue); }

  /**
   * Platform switch. Switching to paper blocks new real buys on that platform at once; open real
   * positions keep their stop order on the exchange and are still managed and sold by the bot.
   */
  setVenueLive(venue, on) {
    if (on) {
      const reason = this.venueBlockedReason(venue);
      if (reason) throw new Error(reason);
      this.venues.add(venue);
      logger.warn(`[LIVE] ${platformName(venue)} switched to ${this.opts.sandbox ? 'the exchange test account' : 'REAL MONEY'}`);
    } else {
      this.venues.delete(venue);
      logger.warn(`[LIVE] ${platformName(venue)} switched to paper: no new real buys there`);
    }
    this.onChange();
  }

  isLive(id) { return this.assets.has(id); }
  getPosition(id) { return this.positions[id] || null; }
  openCount() { return Object.keys(this.positions).length; }

  setLive(asset, on) {
    if (on) {
      const reason = this.blockedReason(asset);
      if (reason) throw new Error(reason);
      this.assets.add(asset.id);
      logger.warn(`[LIVE] ${asset.id} now trades with ${this.opts.sandbox ? 'the exchange test account' : 'REAL MONEY'}`);
    } else {
      if (this.positions[asset.id]) throw new Error('Close the real position first');
      this.assets.delete(asset.id);
      logger.warn(`[LIVE] ${asset.id} back to paper trading`);
    }
    this.onChange();
  }

  // ---------- rules ----------

  #rollDay() {
    const d = dayKey(this.now());
    if (d !== this.daily.day) this.daily = { day: d, realized: 0 };
  }

  canBuy(id) {
    this.#rollDay();
    if (!this.opts.enabled) return { ok: false, reason: 'real money is off (LIVE_TRADING)' };
    if (!this.venues.has(venueOf(id))) return { ok: false, reason: `${platformName(venueOf(id))} is set to paper (Configuration, on the Settings tab)` };
    if (!this.assets.has(id)) return { ok: false, reason: 'not switched to real money' };
    if (this.busy.has(id)) return { ok: false, reason: 'an order is already in progress' };
    if (this.positions[id]) return { ok: false, reason: 'position already open' };
    if (this.openCount() >= this.opts.maxPositions) return { ok: false, reason: `at most ${this.opts.maxPositions} real positions (LIVE_MAX_POSITIONS)` };
    if (this.opts.maxDailyLoss > 0 && -this.daily.realized >= this.opts.maxDailyLoss) {
      return { ok: false, reason: `today's real losses reached ${this.opts.maxDailyLoss} (LIVE_MAX_DAILY_LOSS)` };
    }
    return { ok: true };
  }

  async #locked(id, fn) {
    if (this.busy.has(id)) throw new Error('an order is already in progress for this asset');
    this.busy.add(id);
    try {
      const out = await fn();
      delete this.errors[id];
      return out;
    } catch (err) {
      this.errors[id] = { message: err.message, time: this.now() };
      logger.error(`[LIVE ${id}] ${err.message}`);
      throw err;
    } finally {
      this.busy.delete(id);
      this.onChange();
    }
  }

  // ---------- orders ----------

  /** Real market buy of about `wantCost` (capped), then a protective stop on the exchange. */
  async buy(asset, price, plan) { return this.#open(asset, price, plan, false); }

  /**
   * Real short of about `wantCost` (capped): sold first, bought back later, protected by a stop above the price.
   * Only with a broker that can short; the trader decides when a short may be asked for at all.
   */
  async short(asset, price, plan) { return this.#open(asset, price, plan, true); }

  async #open(asset, price, { wantCost, stopLossPct, takeProfitPct = 0, trailingStopPct = 0, takeProfitRunPct = 0, openedBy = null }, short) {
    const word = short ? 'short' : 'buy';
    const check = this.canBuy(asset.id);
    if (!check.ok) throw new Error(`real ${word} blocked: ${check.reason}`);
    if (!(stopLossPct > 0)) throw new Error(`real ${word}s need a stop-loss`);
    if (short || asset.type === 'cfd') { // checked again at each order: LIVE_CFD or the platform's veto may have changed
      const cfd = this.cfdBlockedReason(asset.venue);
      if (cfd) throw new Error(`real ${word} blocked: ${cfd}`);
    }
    return this.#locked(asset.id, async () => {
      const broker = this.brokerFor(asset.venue);
      if (short && !canShortWith(broker)) throw new Error(`${platformName(asset.venue)} cannot open short positions with real money`);
      const market = marketOf(asset);
      await broker.check();
      const free = await broker.freeCash(market);
      const cost = Math.min(wantCost, this.opts.maxOrder, free * 0.98);
      const min = await broker.minCost(market, price);
      if (!(cost > 0) || cost < min) {
        throw new Error(`order of ${cost.toFixed(2)} is below the exchange minimum of ${min.toFixed(2)} (cash available ${free.toFixed(2)}, cap ${this.opts.maxOrder})`);
      }

      const sign = short ? -1 : 1; // levels below the entry for a long are above it for a short
      // the planned stop goes with the order: a broker that can attach it (eToro) protects the position from the start
      const planned = { stop: price * (1 - sign * stopLossPct) };
      const fill = short ? await broker.openShort(market, cost, price, planned) : await broker.buy(market, cost, price, planned);
      const time = this.now();
      this.trades.push({ side: 'buy', symbol: asset.id, price: fill.price, qty: fill.qty, fee: fill.fee, time, live: true, orderId: fill.orderId, ...(short ? { short: true } : {}) });
      const stop = fill.price * (1 - sign * stopLossPct);
      const pos = {
        symbol: asset.id, venue: asset.venue, market, live: true,
        qty: fill.qty, entry: fill.price, margin: fill.qty * fill.price, leverage: 1, entryFee: fill.fee,
        stop, fixedStop: stop, takeProfit: takeProfitPct > 0 ? fill.price * (1 + sign * takeProfitPct) : null,
        trailingStopPct, takeProfitRunPct: takeProfitPct > 0 && takeProfitRunPct > 0 ? takeProfitRunPct : 0, runHigh: null,
        highest: fill.price, stopOrderId: null, stopExpires: false, openedAt: time,
        ...(short ? { short: true, lowest: fill.price, runLow: null } : {}),
        ...(openedBy ? { openedBy } : {}), // how it was opened (display only, src/strategy/tradeSignals.js)
      };
      this.positions[asset.id] = pos;
      this.lastPrices[asset.id] = fill.price;
      logger.warn(`[LIVE] ${short ? 'SHORT' : 'BUY'} ${fill.qty} ${asset.id} @ ${fill.price} for ${(fill.qty * fill.price).toFixed(2)} (fee ${fill.fee.toFixed(4)})`);

      try {
        const s = await broker.placeStop(market, pos.qty, stop, ...sideOpt(pos));
        pos.stopOrderId = s.orderId;
        pos.stopExpires = !!s.expires;
        if (s.stop > 0 && s.stop !== stop) Object.assign(pos, { stop: s.stop, fixedStop: s.stop }); // the rate the broker really set
      } catch (err) {
        // never keep a real position without protection
        logger.error(`[LIVE ${asset.id}] could not place the stop-loss (${err.message}): ${short ? 'buying back' : 'selling again'}`);
        await this.#sellNow(asset.id, price, 'no-stop');
        throw new Error(`could not place the stop-loss on the exchange, so the position was ${short ? 'bought back' : 'sold again'}: ${err.message}`);
      }
      return pos;
    });
  }

  /** Sell a real position at market (cancels its stop first); a short is bought back. */
  async sell(id, price, reason = 'signal') {
    if (!this.positions[id]) throw new Error('No real position for this asset');
    return this.#locked(id, () => this.#sellNow(id, price, reason));
  }

  async #sellNow(id, price, reason) {
    const pos = this.positions[id];
    const broker = this.brokerFor(pos.venue);
    // stocks: a sell cannot fill while the market is closed, so keep the stop-loss rather than cancel it first
    if (broker.marketOpen && !(await broker.marketOpen(pos.market))) {
      throw new Error('the stock market is closed: nothing was sold and the stop-loss stays on the exchange');
    }
    if (pos.stopOrderId) {
      await broker.cancel(pos.market, pos.stopOrderId);
      const st = await broker.order(pos.market, pos.stopOrderId).catch(() => null);
      if (st?.status === 'filled') return this.#closed(id, st.price, st.fee, this.#stopReason(pos)); // the stop beat us
      if (st?.status === 'open') throw new Error('the stop-loss order could not be cancelled, so nothing was sold; try again');
      pos.stopOrderId = null;
    }
    const held = await broker.held(pos.market, ...sideOpt(pos));
    const qty = Math.min(pos.qty, held);
    if (!(qty > 0)) return this.#closed(id, price, 0, 'outside');
    const fill = pos.short ? await broker.cover(pos.market, qty, price) : await broker.sell(pos.market, qty, price);
    return this.#closed(id, fill.price, fill.fee, reason);
  }

  #stopReason(pos) {
    if (pos.short) { // the mirror: a short's stop only moves down
      if (pos.runLow && pos.takeProfit && pos.stop <= pos.takeProfit * (1 + 1e-9)) return 'take-profit-run';
      return pos.stop < pos.fixedStop * (1 - 1e-9) ? 'trailing-stop' : 'stop-loss';
    }
    if (pos.runHigh && pos.takeProfit && pos.stop >= pos.takeProfit * (1 - 1e-9)) return 'take-profit-run';
    return pos.stop > pos.fixedStop * (1 + 1e-9) ? 'trailing-stop' : 'stop-loss';
  }

  #closed(id, price, fee, reason) {
    const pos = this.positions[id];
    const pnl = (pos.short ? pos.entry - price : price - pos.entry) * pos.qty - fee - pos.entryFee; // a short gains when the price falls
    this.#rollDay();
    this.daily.realized += pnl;
    delete this.positions[id];
    const trade = { side: 'sell', symbol: id, price, qty: pos.qty, pnl, reason, fee, ...(pos.short ? { short: true } : {}), ...closingFields(pos), time: this.now(), live: true }; // closingFields: display only
    this.trades.push(trade);
    logger.warn(`[LIVE] ${pos.short ? 'COVER' : 'SELL'} (${reason}) ${pos.qty} ${id} @ ${price} | PnL ${pnl.toFixed(2)} | today ${this.daily.realized.toFixed(2)}`);
    this.onChange();
    return trade;
  }

  /**
   * Price update: take-profit and the trailing stop (the fixed stop is on the exchange).
   * Returns a promise when it started an order, else null. Never throws.
   */
  onPrice(id, price, high = price, low = price) {
    const pos = this.positions[id];
    this.lastPrices[id] = price;
    if (!pos || this.busy.has(id)) return null;
    if (pos.short) return this.#onPriceShort(id, pos, price, low);
    // Sell at market at the levels paper sells at, from highs before this price only: the trailing stop in
    // TRAIL_STEP steps (pos.trailLevel) and the let-it-run level (floor = take-profit); the higher one sells and
    // names the reason, as for paper. The exchange stop may still be lower, because it moves at most every 30 s
    // and never above the price, so after a fast spike it could miss the drop that paper sells on.
    const trailAt = pos.trailLevel > pos.stop ? pos.trailLevel : 0;
    const runAt = pos.runHigh ? Math.max(pos.takeProfit, pos.runHigh * (1 - pos.takeProfitRunPct)) : 0;
    if (runAt && runAt >= trailAt && price <= runAt) return this.sell(id, price, 'take-profit-run').catch(() => null);
    if (trailAt && price <= trailAt) return this.sell(id, price, 'trailing-stop').catch(() => null);
    pos.highest = Math.max(pos.highest, high);
    if (pos.trailingStopPct > 0) pos.trailLevel = steppedTrail({ trailingStopPct: pos.trailingStopPct, highest: pos.highest, stop: pos.stop, trailStop: pos.trailLevel ?? null });
    pos.lowest = Math.min(pos.lowest ?? pos.entry, price); // display only (Orbit view)
    if (pos.takeProfit && price >= pos.takeProfit) {
      if (!(pos.takeProfitRunPct > 0)) return this.sell(id, price, 'take-profit').catch(() => null);
      if (!pos.runHigh) logger.warn(`[LIVE ${id}] reached the take-profit ${pos.takeProfit}: letting it run until it drops ${(pos.takeProfitRunPct * 100).toFixed(2)}%`);
      pos.runHigh = Math.max(pos.runHigh || 0, high, price);
    }
    if (pos.trailingStopPct > 0 || pos.runHigh) {
      const trail = pos.trailingStopPct > 0 ? pos.highest * (1 - pos.trailingStopPct) : 0;
      const run = pos.runHigh ? Math.max(pos.takeProfit, pos.runHigh * (1 - pos.takeProfitRunPct)) : 0;
      const want = Math.max(trail, run);
      const due = this.now() - (this.lastStopMove[id] || 0) >= MOVE_STOP_EVERY_MS;
      if (want > pos.stop * (1 + MOVE_STOP_MIN_STEP) && want < price && due) {
        this.lastStopMove[id] = this.now();
        return this.#moveStop(id, want).catch(() => null);
      }
    }
    return null;
  }

  /**
   * onPrice for a short, the mirror of a long (as the paper executor's #markShort): the trailing stop and the
   * let-it-run level are above the price and follow its lows, the take-profit is below it. A rise to one of them
   * buys back at market; the exchange stop is lowered towards them, at most every 30 s.
   */
  #onPriceShort(id, pos, price, low) {
    const trailAt = pos.trailLevel > 0 && pos.trailLevel < pos.stop ? pos.trailLevel : Infinity;
    const runAt = pos.runLow ? Math.min(pos.takeProfit, pos.runLow * (1 + pos.takeProfitRunPct)) : Infinity;
    if (runAt < Infinity && runAt <= trailAt && price >= runAt) return this.sell(id, price, 'take-profit-run').catch(() => null);
    if (trailAt < Infinity && price >= trailAt) return this.sell(id, price, 'trailing-stop').catch(() => null);
    pos.lowest = Math.min(pos.lowest ?? pos.entry, low);
    if (pos.trailingStopPct > 0) pos.trailLevel = steppedTrail({ short: true, trailingStopPct: pos.trailingStopPct, lowest: pos.lowest, stop: pos.stop, trailStop: pos.trailLevel ?? null });
    pos.highest = Math.max(pos.highest ?? pos.entry, price); // display only (Orbit view)
    if (pos.takeProfit && price <= pos.takeProfit) {
      if (!(pos.takeProfitRunPct > 0)) return this.sell(id, price, 'take-profit').catch(() => null);
      if (!pos.runLow) logger.warn(`[LIVE ${id}] short reached the take-profit ${pos.takeProfit}: letting it run until it rises ${(pos.takeProfitRunPct * 100).toFixed(2)}%`);
      pos.runLow = Math.min(pos.runLow || Infinity, low, price);
    }
    if (pos.trailingStopPct > 0 || pos.runLow) {
      const trail = pos.trailingStopPct > 0 ? pos.lowest * (1 + pos.trailingStopPct) : Infinity;
      const run = pos.runLow ? Math.min(pos.takeProfit, pos.runLow * (1 + pos.takeProfitRunPct)) : Infinity;
      const want = Math.min(trail, run);
      const due = this.now() - (this.lastStopMove[id] || 0) >= MOVE_STOP_EVERY_MS;
      if (want < pos.stop * (1 - MOVE_STOP_MIN_STEP) && want > price && due) {
        this.lastStopMove[id] = this.now();
        return this.#moveStop(id, want).catch(() => null);
      }
    }
    return null;
  }

  /**
   * The strategy's "On a sell signal: tighten the stop": move the exchange stop up to `stop`, only closer to the
   * price (above the current stop, below the last price), with the same cancel + replace as the trailing stop.
   * The new level counts as the fixed stop, so a later trailing stop starts from it and a hit reads 'stop-loss'
   * (as for paper). Returns a promise (true = moved) or false when there is nothing to move.
   */
  tightenStop(id, stop) {
    const pos = this.positions[id];
    const last = this.lastPrices[id];
    if (!pos || this.busy.has(id) || !(stop > 0) || !(last > 0)) return false;
    if (pos.short ? stop <= last || !(stop < pos.stop) : stop >= last || !(stop > pos.stop)) return false; // a short's stop only comes down
    return this.#moveStop(id, stop).then(() => {
      if (this.positions[id]?.stop === stop) { this.positions[id].fixedStop = stop; return true; }
      return false;
    });
  }

  async #moveStop(id, stop) {
    return this.#locked(id, async () => {
      const pos = this.positions[id];
      if (!pos) return;
      const broker = this.brokerFor(pos.venue);
      if (pos.stopOrderId) {
        await broker.cancel(pos.market, pos.stopOrderId);
        const st = await broker.order(pos.market, pos.stopOrderId).catch(() => null);
        if (st?.status === 'filled') { this.#closed(id, st.price, st.fee, this.#stopReason(pos)); return; }
        if (st?.status === 'open') throw new Error('could not raise the stop: the old stop order could not be cancelled (it stays in place)');
      }
      try {
        const s = await broker.placeStop(pos.market, pos.qty, stop, ...sideOpt(pos));
        // a broker may set a stop less close than asked (eToro's limits): the desk then sells at its own level itself
        Object.assign(pos, { stop: s.stop > 0 ? s.stop : stop, stopOrderId: s.orderId, stopExpires: !!s.expires });
      } catch (err) {
        try { // put the old stop back; if even that fails, do not stay unprotected
          const s = await broker.placeStop(pos.market, pos.qty, pos.stop, ...sideOpt(pos));
          Object.assign(pos, { stopOrderId: s.orderId, stopExpires: !!s.expires });
        } catch {
          pos.stopOrderId = null;
          await this.#sellNow(id, this.lastPrices[id] ?? pos.stop, 'no-stop');
        }
        throw new Error(`could not raise the stop: ${err.message}`);
      }
    });
  }

  /** Check every real position against the exchange: stop filled, stop missing, sold elsewhere, price gapped past the stop. */
  async reconcile() {
    for (const id of Object.keys(this.positions)) {
      if (this.busy.has(id)) continue;
      await this.#locked(id, async () => {
        const pos = this.positions[id];
        const broker = this.brokerFor(pos.venue);
        const last = this.lastPrices[id];
        if (pos.stopOrderId) {
          const st = await broker.order(pos.market, pos.stopOrderId);
          if (st.status === 'filled') return this.#closed(id, st.price, st.fee, this.#stopReason(pos));
          if (st.status === 'open') {
            this.#noteCarryFee(pos, st.carryFee);
            const gapped = pos.short ? last > pos.stop * (1 + GAP_SELL) : last < pos.stop * (1 - GAP_SELL);
            if (last && gapped) return this.#sellNow(id, last, this.#stopReason(pos)); // stop-limit skipped by a gap
            return null;
          }
          pos.stopOrderId = null; // cancelled or expired
        }
        const held = await broker.held(pos.market, ...sideOpt(pos));
        if (held < pos.qty * 0.5) return this.#closed(id, last ?? pos.entry, 0, 'outside');
        if (broker.marketOpen && !(await broker.marketOpen(pos.market))) return null; // stocks: re-place when the market opens
        const s = await broker.placeStop(pos.market, Math.min(pos.qty, held), pos.stop, ...sideOpt(pos));
        Object.assign(pos, { stop: s.stop > 0 ? s.stop : pos.stop, stopOrderId: s.orderId, stopExpires: !!s.expires });
        logger.warn(`[LIVE ${id}] stop-loss placed again at ${pos.stop}`);
        return null;
      }).catch(() => null);
    }
  }

  /**
   * Fees the broker has charged so far on an open position (eToro's overnight fees on CFDs and shorts), when its
   * order() answer for the stop carries them. Display only: the sale still counts the fee the broker reports then.
   */
  #noteCarryFee(pos, fee) {
    if (!Number.isFinite(fee) || fee === pos.carryFee) return;
    pos.carryFee = fee;
    this.onChange();
  }

  /** Panic button: sell every real position. */
  async closeAll(reason = 'panic') {
    await Promise.all(Object.keys(this.positions).map(id => this.sell(id, this.lastPrices[id], reason).catch(() => null)));
  }

  // ---------- state ----------

  todayRealized() { this.#rollDay(); return this.daily.realized; }

  status() {
    return {
      enabled: this.opts.enabled,
      sandbox: this.opts.sandbox,
      maxOrder: this.opts.maxOrder,
      maxDailyLoss: this.opts.maxDailyLoss,
      maxPositions: this.opts.maxPositions,
      todayRealized: this.todayRealized(),
      assets: [...this.assets],
      venues: [...this.venues],
      busy: [...this.busy],
      errors: this.errors,
    };
  }

  snapshot() {
    return { assets: [...this.assets], venues: [...this.venues], positions: this.positions, trades: this.trades, daily: this.daily };
  }

  restore(s = {}) {
    if (Array.isArray(s.assets)) this.assets = new Set(s.assets);
    // saved before the platform switch existed: keep the platforms of the assets that were on real money
    if (Array.isArray(s.venues)) this.venues = new Set(s.venues.map(String));
    else if (Array.isArray(s.assets)) this.venues = new Set(s.assets.map(venueOf));
    if (s.positions && typeof s.positions === 'object') this.positions = s.positions;
    if (Array.isArray(s.trades)) this.trades = s.trades;
    if (s.daily?.day) this.daily = s.daily;
    for (const p of Object.values(this.positions)) this.lastPrices[p.symbol] = p.entry;
  }
}

export default LiveDesk;
