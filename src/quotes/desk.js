import logger from '../logger.js';
import { fetchQuotes } from './fetch.js';
import { learnQuote } from './store.js';

const EVERY_MS = 20_000; // the spread changes slowly next to the price: this keeps the platforms' request limits free
const FIRST_MS = 3_000; // after the feeds have said which markets are closed
const DEMO_SPREAD = 0.0006; // demo: a made-up 0.06%

/**
 * Asks each platform for the bid and ask of its assets and keeps them in store.js.
 * A platform that fails keeps its last quotes until they are too old; the others go on.
 * @param assets  () -> the assets to ask for: only those whose market is open (closed markets quote absurd spreads)
 * @param priceOf (id) -> the latest price, used only for the made-up demo quotes
 */
export class QuoteDesk {
  constructor({ assets, priceOf = () => null, demo = false, fetch = fetchQuotes, everyMs = EVERY_MS, firstMs = FIRST_MS }) {
    Object.assign(this, { assets, priceOf, demo, fetch, everyMs, firstMs });
    this.timer = null;
    this.busy = new Set(); // platforms still answering the last time
    this.failing = new Set(); // platforms whose failure was already logged
  }

  start() {
    if (this.timer) return;
    const run = () => { this.refresh().catch(() => {}); this.timer = setTimeout(run, this.everyMs); this.timer.unref?.(); };
    this.timer = setTimeout(run, this.firstMs);
    this.timer.unref?.();
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  async refresh() {
    const byVenue = new Map();
    for (const a of this.assets()) byVenue.set(a.venue, [...(byVenue.get(a.venue) || []), a]);
    await Promise.all([...byVenue].map(([venue, list]) => (this.demo ? this.#demo(list) : this.#ask(venue, list))));
  }

  async #ask(venue, list) {
    if (this.busy.has(venue)) return;
    this.busy.add(venue);
    try {
      for (const [id, q] of await this.fetch(venue, list)) learnQuote(id, q);
      this.failing.delete(venue);
    } catch (err) {
      if (!this.failing.has(venue)) logger.warn(`[${venue}] no bid and ask now, so the spread may be missing: ${err.message}`);
      this.failing.add(venue);
    } finally {
      this.busy.delete(venue);
    }
  }

  #demo(list) {
    for (const { id, type } of list) {
      const p = this.priceOf(id);
      if (type !== 'forex' && p > 0) learnQuote(id, { bid: p * (1 - DEMO_SPREAD / 2), ask: p * (1 + DEMO_SPREAD / 2) });
    }
  }
}
