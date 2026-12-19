/**
 * The paper twins of the real-money trades. Each real buy gets a twin on a separate paper account (never the
 * bot's paper account): opened at the signal price with the paper slippage and fee, the same stop and targets,
 * fed the same prices, closed by the paper rules (the core PaperExecutor). Each pair is compared by compare.js.
 *
 * Fed by index.js: order(event) from api.liveOrder, price(id, price) on every update, realTrades(list) for the
 * exits the real-money desk makes on its own (exchange stop, take-profit, manual close).
 */
import PaperExecutor from '../../executor/paper.js';
import { comparePair } from './compare.js';

const QUIET = { info() {}, warn() {}, error() {} };
const KEEP = 100; // closed pairs kept (newest)
const shortOf = (e) => (e.side === 'short' ? { short: true } : {}); // longs keep the same saved fields as before

export class TwinBook {
  constructor({ now = Date.now } = {}) {
    this.now = now;
    this.paper = new PaperExecutor(1e15, { logger: QUIET }); // cash never limits a twin
    this.pending = {};  // id -> the 'placed' event of a real buy waiting for its fill
    this.pairs = [];    // newest first
    this.seen = null;   // how many real trades were already looked at (null = not yet: skip the history)
  }

  openPair(id) { return this.pairs.find((p) => p.id === id && p.status === 'open') || null; }

  /** A real order from api.liveOrder. Returns the pairs that changed (to compare and maybe alert). */
  order(e) {
    if (e.side === 'buy' || e.side === 'short') { // a real short gets a paper short as its twin
      if (e.phase === 'placed') { this.pending[e.id] = e; return []; }
      const placed = this.pending[e.id] || e;
      delete this.pending[e.id];
      if (e.phase === 'failed') {
        const pair = { id: e.id, status: 'closed', openedAt: e.at, signalPrice: e.signalPrice, plan: e.plan, ...shortOf(e), failed: e.error, real: null, paper: null };
        return [this.#add(pair)];
      }
      const pos = e.result;
      if (!pos || !(pos.qty > 0)) return [];
      this.paper.slippagePct = e.plan.slippagePct ?? 0;
      const twin = this.paper.open(e.id, e.signalPrice, { qty: pos.qty, stopLossPct: e.plan.stopLossPct, takeProfitPct: e.plan.takeProfitPct || 0, trailingStopPct: e.plan.trailingStopPct || 0, takeProfitRunPct: e.plan.takeProfitRunPct || 0, feePct: e.plan.feePct, short: e.side === 'short', time: e.at });
      if (!twin) return [];
      const pair = {
        id: e.id, status: 'open', openedAt: pos.openedAt ?? e.at, signalPrice: e.signalPrice, plan: e.plan, ...shortOf(e), delayMs: Math.max(0, e.at - placed.at),
        real: { entry: pos.entry, qty: pos.qty, fee: pos.entryFee ?? 0, stop: pos.stop },
        paper: { entry: twin.entry, qty: twin.qty, fee: twin.entryFee, stop: twin.stop },
      };
      return [this.#add(pair)];
    }
    // a sell (or a cover of a short) from a signal: paper closes at the signal too; the real result comes with realTrades()
    if ((e.side === 'sell' || e.side === 'cover') && e.phase === 'placed') {
      const pair = this.openPair(e.id);
      if (!pair || pair.paper.exitReason) return [];
      this.paper.slippagePct = pair.plan.slippagePct ?? 0;
      const t = this.paper.close(e.id, e.signalPrice, 'signal', { time: e.at });
      if (t) this.#paperExit(pair, t);
      return [pair];
    }
    return [];
  }

  /** A new price: the twins follow the paper rules (stop, trailing, take-profit). */
  price(id, price) {
    const pair = this.openPair(id);
    if (!pair || pair.paper.exitReason || !(price > 0)) return [];
    this.paper.slippagePct = pair.plan.slippagePct ?? 0;
    const t = this.paper.markToMarket(id, { open: price, high: price, low: price, close: price, timestamp: this.now() });
    if (!t) return [];
    this.#paperExit(pair, t);
    return [pair];
  }

  /** The real-money trades list: each new sell closes the real side of its pair. */
  realTrades(list) {
    if (this.seen === null || this.seen > list.length) { this.seen = list.length; return []; } // start: only new ones count
    const fresh = list.slice(this.seen);
    this.seen = list.length;
    const changed = [];
    for (const t of fresh) {
      if (t.side !== 'sell') continue;
      const pair = this.openPair(t.symbol);
      if (!pair) continue;
      pair.real = { ...pair.real, exit: t.price, exitFee: t.fee ?? 0, exitReason: t.reason, exitTime: t.time, pnl: t.pnl };
      if (!pair.paper.exitReason) {
        // the real one ended first: note that paper would still hold, and end the twin there for the record
        const twin = this.paper.close(t.symbol, t.price, 'still-open', { exact: true, time: t.time });
        pair.paper = { ...pair.paper, exit: twin?.price ?? t.price, exitReason: 'still-open', pnl: twin?.pnl ?? 0, exitFee: twin?.fee ?? 0 };
      }
      pair.status = 'closed';
      this.#check(pair);
      changed.push(pair);
    }
    return changed;
  }

  #paperExit(pair, t) {
    pair.paper = { ...pair.paper, exit: t.price, exitFee: t.fee, exitReason: t.reason, exitTime: t.time, pnl: t.pnl };
    this.#check(pair);
  }

  #add(pair) {
    this.pairs.unshift(pair);
    this.#check(pair);
    const open = this.pairs.filter((p) => p.status === 'open');
    this.pairs = [...open, ...this.pairs.filter((p) => p.status !== 'open').slice(0, KEEP)].sort((a, b) => b.openedAt - a.openedAt);
    return pair;
  }

  #check(pair) { pair.findings = comparePair(pair, this.tol || { pricePct: 0.2, feePts: 0.05, pnlPts: 0.5 }); }

  /** Compare every pair again with new limits. */
  setLimits(tol) { this.tol = tol; for (const p of this.pairs) this.#check(p); }

  /** For the status, the route and the saved state: the pairs with their dashboard key and findings. */
  view() {
    return this.pairs.map((p) => ({ ...p, key: p.status === 'open' ? `open|${p.id}` : `${p.id}|${p.real?.exitTime ?? p.openedAt}` }));
  }

  /**
   * After a start: a pair still open whose real position is gone was closed while the bot was off. Its real exit is
   * unknown, so it is ended without a comparison of the exit. `openIds` = the real positions open now.
   */
  dropGone(openIds) {
    for (const p of this.pairs) {
      if (p.status !== 'open' || openIds.has(p.id)) continue;
      p.status = 'closed';
      p.gone = true;
      delete this.paper.positions[p.id];
    }
  }

  /** Saved state: the pairs and the open twins (not the twin account's trade list). */
  snapshot() { return { pairs: this.pairs, twins: this.paper.positions }; }
  restore(s) {
    if (!Array.isArray(s?.pairs)) return;
    this.pairs = s.pairs;
    if (s.twins && typeof s.twins === 'object') this.paper.restore({ positions: s.twins });
  }
}
