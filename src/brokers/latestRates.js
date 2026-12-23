/**
 * The latest ECB euro rate of each currency (ecb.js), kept in memory. Used by the plugins
 * currency-portfolios and paper-wallets. Asked again after
 * REFRESH_MS, or RETRY_MS after a failed download. Demo mode: a fixed made-up dollar rate, no network.
 */
import { fetchEcbRates } from './ecb.js';

export const REFRESH_MS = 6 * 3600_000; // new ECB rates come once a working day
export const RETRY_MS = 10 * 60_000;
export const LOOKBACK_DAYS = 10; // no rates on weekends and holidays: take the last one
export const MAX_CURRENCIES = 20;
export const DEMO_RATE = 0.92; // euro per dollar in demo mode (the same as the trader's demo rate)

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

export class LatestRates {
  constructor({ fetch = globalThis.fetch, now = () => Date.now(), demo = false } = {}) {
    this.fetch = fetch;
    this.now = now;
    this.demo = demo;
    this.book = {}; // CCY -> { rate, day, at, error }; rate null = the ECB has none
  }

  /** { rates: { CCY: { rate, day } }, error? } for these currencies; the euro itself is always 1. */
  async get(ccys) {
    const wanted = ccys.filter((c) => c !== 'EUR');
    if (this.demo) return { rates: wanted.includes('USD') ? { USD: { rate: DEMO_RATE, day: null } } : {} };
    const stale = wanted.filter((c) => {
      const have = this.book[c];
      return !have || this.now() - have.at > (have.error ? RETRY_MS : REFRESH_MS);
    });
    if (stale.length) await this.#download(stale);
    const rates = {};
    for (const c of wanted) if (this.book[c].rate > 0) rates[c] = { rate: this.book[c].rate, day: this.book[c].day };
    const error = wanted.map((c) => this.book[c].error).find(Boolean);
    return { rates, ...(error ? { error } : {}) };
  }

  async #download(ccys) {
    const at = this.now();
    try {
      const { rates } = await fetchEcbRates({ ccys, from: dayOf(at - LOOKBACK_DAYS * 86_400_000), to: dayOf(at), fetch: this.fetch });
      for (const c of ccys) {
        const day = Object.keys(rates[c] || {}).sort().at(-1) ?? null;
        this.book[c] = { rate: day ? rates[c][day] : null, day, at, error: null };
      }
    } catch (err) {
      // keep the last rate we had; try again after RETRY_MS
      for (const c of ccys) this.book[c] = { rate: null, day: null, ...this.book[c], at, error: `ECB rates: ${err.message}` };
    }
  }
}
