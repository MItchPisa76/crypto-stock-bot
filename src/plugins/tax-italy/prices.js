/**
 * Closing prices on 31 December, for the holdings still open at the end of a year (duties.js): the close of the
 * last daily candle that starts on that day (UTC) or in the 10 days before it (a stock market is closed on 31
 * December some years). Past days never change, so they are kept in data/tax-italy-prices.json; memory only in
 * demo mode (no file). Downloaded through the core's candle reader (exchange/data.js, read only).
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataPath } from '../../dataDir.js';

export const PRICES_FILE = path.resolve(dataPath('tax-italy-prices.json'));
const LOOKBACK_DAYS = 10;
const RETRY_MS = 10 * 60_000;
const DAY_MS = 86_400_000;
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

export class PriceBook {
  /** fetchCandles(asset, timeframe, { since, limit }) -> candles oldest first ({ timestamp, close }). */
  constructor({ file = PRICES_FILE, fetchCandles, now = () => Date.now() } = {}) {
    this.file = file;
    this.fetchCandles = fetchCandles;
    this.now = now;
    this.prices = {}; // id -> day -> { price, day } (found prices only)
    this.tried = {}; // `${id}|${day}` -> time of the last failed try
    this.why = {}; // `${id}|${day}` -> why the last try found nothing
    this.error = null;
    this.busy = null;
    if (file) {
      try { this.prices = JSON.parse(fs.readFileSync(file, 'utf8')).prices || {}; } catch { /* none saved yet */ }
    }
  }

  /** { price, day } (day = the candle's day), or { price: null, why }. */
  lookup(id, day) {
    const p = this.prices[id]?.[day];
    if (p) return p;
    if (day >= utcDay(this.now())) return { price: null, why: 'that day has not ended yet' };
    if (this.why[`${id}|${day}`]) return { price: null, why: this.why[`${id}|${day}`] };
    return { price: null, why: 'not downloaded yet' };
  }

  /** Download the closing prices the duties wait for: needs [{ id, day }], assetOf(id) -> asset or null. */
  update(needs, assetOf) {
    if (this.busy) return this.busy;
    const today = utcDay(this.now());
    const open = needs.filter((n) => n.day < today && !this.prices[n.id]?.[n.day] && !(this.now() - (this.tried[`${n.id}|${n.day}`] || 0) < RETRY_MS));
    if (!open.length) return Promise.resolve({ updated: false, error: null });
    this.busy = this.#download(open, assetOf).finally(() => { this.busy = null; });
    return this.busy;
  }

  async #download(needs, assetOf) {
    let updated = false;
    this.error = null;
    for (const n of needs) {
      const asset = assetOf(n.id);
      if (!asset) { this.#failed(n, 'the asset is no longer in the list: add it again to read its price'); continue; }
      try {
        // A daily candle may be stamped at midnight UTC (crypto) or later that morning (Alpaca: New York
        // midnight): any candle that starts before the day ends counts.
        const dayEnd = Date.parse(`${n.day}T00:00:00Z`) + DAY_MS;
        const candles = await this.fetchCandles(asset, '1d', { since: dayEnd - (LOOKBACK_DAYS + 1) * DAY_MS, limit: LOOKBACK_DAYS + 3 });
        const last = (candles || []).filter((c) => c.timestamp < dayEnd && c.close > 0).at(-1);
        if (last) { (this.prices[n.id] ||= {})[n.day] = { price: last.close, day: utcDay(last.timestamp) }; updated = true; }
        else this.#failed(n, `no daily candle on it or in the ${LOOKBACK_DAYS} days before`);
      } catch (err) {
        this.error = err.message;
        this.#failed(n, `the download failed: ${err.message}`);
      }
    }
    if (updated) this.#save();
    return { updated, error: this.error };
  }

  /** Nothing found: tried again after RETRY_MS (a candle may come later, or the asset may be added back). */
  #failed(n, why) {
    this.tried[`${n.id}|${n.day}`] = this.now();
    this.why[`${n.id}|${n.day}`] = why;
  }

  #save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ prices: this.prices }, null, 2));
  }
}
