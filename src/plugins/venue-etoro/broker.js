import { sleep } from '../../brokers/util.js';
import { parseEtoro } from './ids.js';
import { readCash, readCloseRate, readOrder, readPortfolio, readRates } from './replies.js';
import { ROUTES } from './routes.js';

/**
 * eToro orders for the core live desk (the broker contract in src/brokers/interface.js). The desk keeps
 * the caps, the stop after every buy and the reconcile loop; this file only talks to eToro.
 *
 * eToro works with positions, not orders: a buy opens a position, a sell closes it, and the stop-loss
 * is a rate set on the position. So:
 *   buy        opens a position with an amount in dollars (leverage 1, long only) with the planned stop-loss already on it,
 *              and waits until it shows in the portfolio; if it does not show in time, it asks eToro to cancel the order
 *   placeStop  sets the position's stop-loss rate and waits until the portfolio shows it; id "sl:<positionId>"
 *   cancel     lets go of the stop without removing it at eToro: the next placeStop replaces the rate and closing
 *              removes it, so the position is never left without a stop between the two
 *   sell       closes the one position the bot opened (same instrument, same units); after a restart the bot knows its
 *              own from the stop id the desk saved ("sl:<positionId>"); if it still cannot tell, nothing is sold
 *
 * Real money is refused until the demo checks have passed (demoChecks.js): a Test connection on the demo keys and
 * one full demo trade (buy, stop read back, close), which this file records when it happens.
 */
const env = (k) => (process.env[k] || '').trim();
const same = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
// eToro may round a stop to the instrument's precision (a coin at 0.05 with 4 decimals moves it by up to 0.1%)
const near = (a, b) => Math.abs(a - b) <= 1e-3 * Math.abs(b);
const STOP_ID = /^sl:(\d{1,18})$/;

export class EtoroBroker {
  constructor({ venue, sandbox = false, wait = sleep, now = () => Date.now(), fillWaitMs = 30_000, pollMs = 2_000 }) {
    this.venue = venue;
    this.sandbox = sandbox;
    this.account = sandbox ? 'demo' : 'real';
    this.api = venue.client(this.account);
    this.routes = ROUTES[this.account];
    Object.assign(this, { wait, now, fillWaitMs, pollMs });
    this.mine = new Set();      // positions the bot opened in this session
    this.stops = new Map();     // positionId -> the stop rate the bot set
    this.released = new Set();  // positionIds whose stop the desk let go of (see cancel)
  }

  async check() {
    if (!this.sandbox) {
      const locked = this.venue.checks.missing();
      if (locked) throw new Error(locked);
    }
    if (!this.api.hasKeys()) throw new Error(`Add the eToro ${this.sandbox ? 'demo' : 'real-money'} API key and user key in the Configuration section of the Settings tab first`);
    return true;
  }

  // ---------------------------------------------------------------- reading

  async #portfolio() { return readPortfolio(await this.api.get(this.routes.portfolio)); }

  /** The long positions on this market's instrument. */
  async #held(market) {
    const d = await this.venue.resolve(market, this.api);
    const { positions } = await this.#portfolio();
    return { d, list: positions.filter(p => p.isBuy && p.instrumentId === d.instrumentId) };
  }

  /** The one position of `qty` units on this market: the bot's own when several match; else an error. */
  async #positionOf(market, qty) {
    const { d, list } = await this.#held(market);
    const matching = list.filter(p => same(p.units, qty));
    const hits = matching.length > 1 ? matching.filter(p => this.mine.has(p.positionId)) : matching;
    if (hits.length === 1) return hits[0];
    if (!matching.length) throw new Error(`eToro has no position of ${qty} ${d.etoroSymbol}: check it on eToro`);
    throw new Error(`eToro has several positions of ${qty} ${d.etoroSymbol} and the bot cannot tell which is its own: close it on eToro`);
  }

  async #price(market) {
    const d = await this.venue.resolve(market, this.api);
    return readRates(await this.api.get(ROUTES.rates, { instrumentIds: d.instrumentId })).get(d.instrumentId)?.price ?? null;
  }

  /** The rate a closed position was closed at, from eToro's trade history, else null. */
  async #closeRate(positionId) {
    return this.api.get(ROUTES.history, { limit: 50 }).then(b => readCloseRate(b, positionId)).catch(() => null);
  }

  async #until(test, what) {
    const end = this.now() + this.fillWaitMs;
    for (;;) {
      const v = await test();
      if (v) return v;
      if (this.now() > end) throw new Error(`eToro did not confirm ${what} in time: check it on eToro`);
      await this.wait(this.pollMs);
    }
  }

  async freeCash() {
    const { available } = readCash(await this.api.get(this.routes.pnl));
    if (!(available > 0)) throw new Error('No cash available in the eToro account');
    return available;
  }

  /** eToro's smallest position is about 10 dollars (ETORO_MIN_ORDER changes it). */
  async minCost() {
    const n = Number(env('ETORO_MIN_ORDER'));
    return Number.isFinite(n) && n > 0 && n < 10_000 ? n : 10;
  }

  quoteOf() { return 'USD'; }
  async marketOpen(market) { return (await this.venue.clock({ type: parseEtoro(market).type })).isOpen; }

  // ---------------------------------------------------------------- orders

  async buy(market, cost, refPrice, { stop } = {}) {
    await this.check();
    const { d, list } = await this.#held(market);
    const before = new Set(list.map(p => p.positionId));
    const amount = Math.floor(cost * 100) / 100; // never more than allowed
    const order = { action: 'open', transaction: 'buy', instrumentId: d.instrumentId, orderType: 'mkt', amount, leverage: 1 };
    // the stop rides on the order, so even a position eToro fills late is never without one (placeStop then sets the exact rate)
    const stopRate = stop > 0 && stop < refPrice ? Number(stop.toPrecision(8)) : null;
    if (stopRate) Object.assign(order, { stopLossRate: stopRate, stopLossType: 'fixed' });
    const reply = readOrder(await this.api.post(this.routes.open, order));
    let pos;
    try {
      pos = await this.#until(async () => {
        const now = (await this.#held(market)).list.filter(p => !before.has(p.positionId));
        // the position eToro named; without a name, the newest new one
        if (reply.positionId) return now.find(p => p.positionId === reply.positionId) || null;
        return now.sort((a, b) => b.positionId - a.positionId)[0] || null;
      }, `the ${d.etoroSymbol} buy (order ${reply.orderId || reply.referenceId})`);
    } catch (err) {
      const asked = reply.orderId ? await this.api.request('DELETE', this.routes.cancel(encodeURIComponent(reply.orderId))).then(() => true, () => false) : false;
      throw new Error(`${err.message}. ${asked ? 'The bot asked eToro to cancel the order. ' : ''}If it fills anyway, the position${stopRate ? ` has its stop-loss at ${stopRate}, but` : ''} is not followed by the bot: close it on eToro`);
    }
    this.mine.add(pos.positionId);
    return { orderId: String(pos.positionId), qty: pos.units, price: pos.openRate, fee: 0 };
  }

  async sell(market, qty) {
    await this.check();
    const pos = await this.#positionOf(market, qty);
    await this.api.post(this.routes.close(pos.positionId), {});
    await this.#until(async () => !(await this.#held(market)).list.some(p => p.positionId === pos.positionId), `the ${market} sell`);
    const price = (await this.#closeRate(pos.positionId)) ?? (await this.#price(market));
    if (!(price > 0)) throw new Error(`eToro closed the ${market} position but sent no rate`);
    this.mine.delete(pos.positionId);
    // a demo position that went through buy, stop read back and close: one full round trip worked
    if (this.sandbox && this.stops.has(pos.positionId)) this.venue.checks.markRoundTrip();
    return { orderId: `close:${pos.positionId}`, qty: pos.units, price, fee: 0 };
  }

  async placeStop(market, qty, stop) {
    await this.check();
    const pos = await this.#positionOf(market, qty);
    const rate = Number(stop.toPrecision(8));
    await this.api.patch(this.routes.position(pos.positionId), { stopLossRate: rate, stopLossType: 'fixed' });
    await this.#until(async () => {
      const p = (await this.#held(market)).list.find(x => x.positionId === pos.positionId);
      if (!p) throw new Error(`the ${market} position closed while setting its stop-loss`);
      return p.stopLossRate > 0 && near(p.stopLossRate, rate);
    }, `the ${market} stop-loss at ${rate}`);
    this.stops.set(pos.positionId, rate);
    this.released.delete(pos.positionId);
    return { orderId: `sl:${pos.positionId}`, expires: false };
  }

  async cancel(market, orderId) {
    const m = STOP_ID.exec(String(orderId));
    if (!m) throw new Error('bad eToro stop id');
    this.mine.add(Number(m[1])); // the desk saved this id: after a restart, it tells the bot's position apart
    this.released.add(Number(m[1]));
  }

  async order(market, orderId) {
    const m = STOP_ID.exec(String(orderId));
    const id = Number(m ? m[1] : orderId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('bad eToro order id');
    const { list } = await this.#held(market);
    const p = list.find(x => x.positionId === id);
    if (m && p) this.mine.add(id); // see cancel
    if (!m) return p ? { status: 'filled', price: p.openRate, qty: p.units, fee: 0 } : { status: 'canceled', price: null, qty: 0, fee: 0 };
    if (p) return { status: !this.released.has(id) && p.stopLossRate > 0 ? 'open' : 'canceled', price: null, qty: p.units, fee: 0 };
    // the position is gone: closed by its stop (or by hand on eToro); without a listed rate, the stop the bot set
    const price = (await this.#closeRate(id)) ?? this.stops.get(id) ?? null;
    if (!(price > 0)) throw new Error(`eToro closed position ${id} but its close rate is not known yet`);
    return { status: 'filled', price, qty: null, fee: 0 };
  }

  async held(market) {
    const { list } = await this.#held(market);
    return list.reduce((s, p) => s + p.units, 0);
  }

  async openOrders() {
    const { positions } = await this.#portfolio();
    return positions.filter(p => p.isBuy && p.stopLossRate > 0)
      .map(p => ({ orderId: `sl:${p.positionId}`, symbol: `#${p.instrumentId}`, side: 'sell', qty: p.units, type: 'stop', stop: p.stopLossRate }));
  }

  async positions() {
    const { positions } = await this.#portfolio();
    return positions.filter(p => p.isBuy).map(p => ({ symbol: `#${p.instrumentId}`, qty: p.units, avgPrice: p.openRate, currency: 'USD' }));
  }

  async cash() {
    const c = readCash(await this.api.get(this.routes.pnl));
    return { currency: 'USD', available: c.available, total: c.total };
  }
}
