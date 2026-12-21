/**
 * Euro rates for the entry values: the ECB's daily rates (core src/brokers/ecb.js), kept in memory per currency.
 * One download per currency covers from the earliest day asked to today; it is asked again only for an earlier
 * day or after REFRESH_MS (new days). Demo mode: a fixed made-up rate, no network.
 */
import { fetchEcbRates } from '../../brokers/ecb.js';

export const REFRESH_MS = 6 * 3600_000; // new ECB rates come once a working day
export const RETRY_MS = 10 * 60_000; // after a failed download
export const LOOKBACK_DAYS = 10; // the entry day may be a weekend or a holiday: start a little earlier
export const DEMO_RATE = 0.92; // euro per dollar in demo mode (the same as the trader's demo rate)
export const FIRST_DAY = '1999-01-04'; // the first ECB reference rate

const DAY_MS = 86_400_000;
export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const daysBefore = (day, n) => dayOf(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS);

export class EuroRates {
  constructor({ fetch = globalThis.fetch, now = () => Date.now(), demo = false } = {}) {
    this.fetch = fetch;
    this.now = now;
    this.demo = demo;
    this.book = {}; // CCY -> { from, rates: { day: euro per unit }, at, error }
    this.busy = {}; // CCY -> the download running
  }

  /** The rates of `ccy` from `from` ('YYYY-MM-DD') to today: { ccy, rates } or { ccy, fixed } or { ccy, rates, error }. */
  async get(ccy, from) {
    if (ccy === 'EUR') return { ccy, fixed: 1 };
    if (this.demo) return { ccy, fixed: DEMO_RATE, note: 'demo rate' };
    const start = daysBefore(from < FIRST_DAY ? FIRST_DAY : from, LOOKBACK_DAYS);
    const have = this.book[ccy];
    const age = have ? this.now() - have.at : Infinity;
    const stale = !have || start < have.from || age > (have.error ? RETRY_MS : REFRESH_MS);
    if (stale) await (this.busy[ccy] ||= this.#download(ccy, have && have.from < start ? have.from : start).finally(() => { delete this.busy[ccy]; }));
    const b = this.book[ccy];
    return { ccy, rates: b.rates, ...(b.error ? { error: b.error } : {}) };
  }

  async #download(ccy, from) {
    const old = this.book[ccy];
    try {
      const { rates } = await fetchEcbRates({ ccys: [ccy], from, to: dayOf(this.now()), fetch: this.fetch });
      this.book[ccy] = { from, rates: rates[ccy] || {}, at: this.now(), error: null };
    } catch (err) {
      // keep what we had; try again after RETRY_MS
      this.book[ccy] = { from: old?.from ?? from, rates: old?.rates || {}, at: this.now(), error: `ECB rates: ${err.message}` };
    }
  }
}
