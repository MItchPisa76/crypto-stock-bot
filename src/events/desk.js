import path from 'path';
import logger from '../logger.js';
import { EventStore, loadEventFolder, fetchFinnhubEarnings } from './index.js';
import { calendarFor } from '../calendar/exchanges.js';
import { dataPath } from '../dataDir.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);

/**
 * The events the running bot uses: every .csv / .ics file in the events folder (data/events by default),
 * plus earnings dates from Finnhub for US stocks when FINNHUB_API_KEY is set (refreshed every 12 hours,
 * at most one request every 2 seconds). Demo mode adds a few clearly made-up events so the dashboard
 * has something to show. Nothing here can make the bot trade more: a missing calendar only means the
 * event rules do nothing, and the dashboard says so.
 */
export class EventsDesk {
  constructor({ dir = path.resolve(dataPath('events')), demo = false, apiKey = () => process.env.FINNHUB_API_KEY, fetchFn, now = () => Date.now() } = {}) {
    this.dir = dir;
    this.demo = demo;
    this.apiKey = apiKey;
    this.fetchFn = fetchFn;
    this.now = now;
    this.timer = null;
    this.earningsAt = 0;
    this.earningsBusy = false;
    this.store = new EventStore();
    this.earningsStore = null; // the last Finnhub answers, kept across reloads of the folder
    this.reload();
  }

  /** Read the folder again (and keep the earnings dates fetched so far). */
  reload() {
    const store = this.demo ? demoEvents(this.now()) : loadEventFolder(this.dir);
    if (this.earningsStore) {
      for (const [sym, list] of Object.entries(this.earningsStore.earningsMap)) {
        store.earningsMap[sym] = [...(store.earningsMap[sym] || []), ...list].sort((a, b) => (a.date < b.date ? -1 : 1));
        store.setEarningsCover(sym, this.earningsStore.coverEarnings[sym]);
      }
      store.problems.push(...this.earningsStore.problems);
    }
    this.store = store;
    return this;
  }

  /** US stocks the earnings rule can look up (Finnhub uses US tickers). */
  static earningsSymbols(assets) {
    return [...new Set(assets.filter(a => a.type === 'stock' && calendarFor(a) === 'XNYS').map(a => String(a.symbol).toUpperCase().split('@')[0]))];
  }

  async refreshEarnings(assets) {
    if (this.demo || this.earningsBusy) return;
    const symbols = EventsDesk.earningsSymbols(assets);
    if (!symbols.length) return;
    const key = this.apiKey();
    if (!key) return; // the status says the earnings dates are not loaded
    this.earningsBusy = true;
    try {
      const now = this.now();
      const fresh = await fetchFinnhubEarnings(new EventStore(), symbols, { apiKey: key, from: iso(now - 7 * DAY), to: iso(now + 120 * DAY), ...(this.fetchFn ? { fetchFn: this.fetchFn } : {}) });
      this.earningsStore = fresh;
      this.earningsAt = now;
      this.reload();
      logger.info(`[EVENTS] earnings dates loaded for ${Object.keys(fresh.coverEarnings).length} of ${symbols.length} stock(s)`);
    } finally {
      this.earningsBusy = false;
    }
  }

  start(assetsFn) {
    if (this.timer) return;
    const tick = () => this.refreshEarnings(assetsFn()).catch(err => logger.warn(`[EVENTS] ${err.message}`));
    tick();
    this.timer = setInterval(tick, 12 * HOUR);
    this.timer.unref?.();
  }

  stop() { clearInterval(this.timer); this.timer = null; }

  status(assets = []) {
    const s = this.store.summary();
    const now = this.now();
    const symbols = EventsDesk.earningsSymbols(assets);
    return {
      demo: this.demo,
      folder: this.demo ? null : this.dir,
      macroCovered: this.store.covers(now),
      macroCovers: s.macroCovers,
      macroCount: s.macro,
      sources: s.sources,
      earnings: s.earnings,
      earningsMissing: symbols.filter(sym => !this.store.earnings(sym)),
      finnhub: { keySet: !!this.apiKey(), loadedAt: this.earningsAt || null },
      problems: s.problems,
    };
  }
}

/** Made-up events around now for demo mode. The names say so; they are not real dates. */
export function demoEvents(now) {
  const store = new EventStore();
  const at = (h) => now + h * HOUR;
  const macro = [
    { time: at(0.7), type: 'FOMC', name: 'Demo FOMC statement (made up)', currency: 'USD', impact: 'high' },
    { time: at(26), type: 'ECB', name: 'Demo ECB decision (made up)', currency: 'EUR', impact: 'high' },
    { time: at(50), type: 'CPI', name: 'Demo US CPI (made up)', currency: 'USD', impact: 'high' },
    { time: at(-3), type: 'NFP', name: 'Demo US jobs report (made up)', currency: 'USD', impact: 'high' },
  ].map(e => ({ ...e, source: 'demo' }));
  store.add({ macro, earnings: { AAPL: [{ date: iso(now + 3 * DAY), hour: 'amc', source: 'demo' }] }, problems: [], covers: [{ kind: 'macro', from: iso(now - 30 * DAY), to: iso(now + 30 * DAY) }, { kind: 'earnings', symbol: 'AAPL', from: iso(now - 30 * DAY), to: iso(now + 30 * DAY) }] });
  store.sources.push('demo events (made up)');
  return store;
}
