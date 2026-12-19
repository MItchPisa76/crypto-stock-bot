/**
 * The ECB rates the tax figures use, kept in data/tax-italy-rates.json (memory only in demo mode and tests).
 *
 * The law (TUIR art. 9 c. 2): an amount in a foreign currency is valued at the rate of the day it was received
 * or paid, or else of the nearest earlier day. So a day without an ECB rate (weekend, TARGET holiday) takes the
 * last published one, looking back at most LOOKBACK_DAYS. A day not downloaded yet, or today before the ECB
 * has published, has no rate: the trade waits, it is never valued at an older rate by mistake.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fetchEcbRates } from './ecb.js';
import { romeDay } from './currency.js';
import { dataPath } from '../../dataDir.js';

export const RATES_FILE = path.resolve(dataPath('tax-italy-rates.json'));
export const LOOKBACK_DAYS = 10; // longest TARGET closure is 4 days (Easter, Christmas): 10 is plenty
const RETRY_MS = 10 * 60_000; // automatic downloads: at most one try every 10 minutes

/** 'YYYY-MM-DD' moved by n days. */
export function shiftDay(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export class RateBook {
  /** file: where to save (null = memory only); fetch: passed to the download (tests use a fake). */
  constructor({ file = RATES_FILE, fetch = globalThis.fetch, now = () => Date.now() } = {}) {
    this.file = file;
    this.fetch = fetch;
    this.now = now;
    this.rates = {}; // CCY -> { day: euro per unit }
    this.covered = {}; // CCY -> { from, to }: the days downloaded (a day in it without a rate had none)
    this.fetchedAt = null;
    this.error = null;
    this.triedAt = 0;
    this.busy = null;
    this.#load();
  }

  #load() {
    if (!this.file) return;
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const [ccy, days] of Object.entries(d.rates || {})) {
        if (!/^[A-Z]{3}$/.test(ccy) || !days || typeof days !== 'object') continue;
        this.rates[ccy] = Object.fromEntries(Object.entries(days).filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && v > 0));
      }
      for (const [ccy, c] of Object.entries(d.covered || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(c?.from) && /^\d{4}-\d{2}-\d{2}$/.test(c?.to)) this.covered[ccy] = { from: c.from, to: c.to };
      this.fetchedAt = Number.isFinite(d.fetchedAt) ? d.fetchedAt : null;
    } catch {
      // no file yet, or unreadable: start empty and download again
    }
  }

  #save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ source: 'ECB euro reference rates (euro per unit = 1 / ECB rate)', fetchedAt: this.fetchedAt, covered: this.covered, rates: this.rates }, null, 1));
  }

  /** The rate for a currency on a day: { rate, day } or { rate: null, why }. The shape eurRate() takes. */
  lookup(ccy, day) {
    if (ccy === 'EUR') return { rate: 1, day };
    const c = this.covered[ccy];
    if (!c || day < c.from || day > c.to) return { rate: null, why: day >= romeDay(this.now()) ? 'the ECB has not published it yet' : 'not downloaded yet' };
    const table = this.rates[ccy] || {};
    for (let i = 0, d = day; i <= LOOKBACK_DAYS && d >= c.from; i++, d = shiftDay(d, -1)) {
      if (table[d] > 0) return { rate: table[d], day: d };
    }
    return { rate: null, why: Object.keys(table).length ? `no ECB rate on or in the ${LOOKBACK_DAYS} days before it` : `the ECB publishes no ${ccy} rate` };
  }

  /**
   * The monthly average rate of the month of `day`, for quadro RW (the instructions: the monthly average rates
   * of the Agenzia's provvedimento, which lists the Banca d'Italia averages of the ECB daily rates): the mean of
   * the ECB quotes (units per euro) of the month, as euro per unit. { rate, day: 'YYYY-MM', partial } or
   * { rate: null, why }. A month not over, or not fully downloaded, has none, unless `partial` (an estimate for
   * the year still running: the days published so far).
   */
  monthAverage(ccy, day, { partial = false } = {}) {
    const month = day.slice(0, 7);
    if (ccy === 'EUR') return { rate: 1, day: month };
    const first = `${month}-01`;
    const last = shiftDay(`${shiftDay(first, 32).slice(0, 7)}-01`, -1);
    const c = this.covered[ccy];
    const ended = last < romeDay(this.now());
    if (!ended && !partial) return { rate: null, why: `${month} is not over yet` };
    if (!c || c.from > first || c.to < (ended ? last : first)) return { rate: null, why: 'not downloaded yet' };
    const quotes = Object.entries(this.rates[ccy] || {}).filter(([d]) => d >= first && d <= last).map(([, v]) => 1 / v);
    if (!quotes.length) return { rate: null, why: `no ECB rate in ${month}` };
    const mean = quotes.reduce((a, b) => a + b, 0) / quotes.length;
    return { rate: 1 / mean, day: month, partial: !ended };
  }

  /** The download that would cover these { ccy, day } needs: { ccys, from, to } or null. Past today = later. */
  plan(needs) {
    const today = romeDay(this.now());
    const open = (needs || []).filter((n) => /^[A-Z]{3}$/.test(n.ccy) && n.ccy !== 'EUR' && n.day <= today && !this.#settled(n));
    if (!open.length) return null;
    const from = shiftDay(open.map((n) => n.day).sort()[0], -LOOKBACK_DAYS);
    return { ccys: [...new Set(open.map((n) => n.ccy))].sort(), from, to: today };
  }

  /** A need the downloaded days already answer (with a rate, or for good without one). */
  #settled({ ccy, day }) {
    const c = this.covered[ccy];
    return !!c && day >= c.from && day <= c.to;
  }

  /**
   * Download what the needs miss. force = now, else at most one try every 10 minutes. Returns
   * { updated, error }. One download at a time; a failure keeps the rates already saved.
   */
  async update(needs, { force = false } = {}) {
    if (this.busy) return this.busy;
    const plan = this.plan(needs);
    if (!plan) return { updated: false, error: null };
    if (!force && this.now() - this.triedAt < RETRY_MS) return { updated: false, error: this.error };
    this.triedAt = this.now();
    this.busy = this.#download(plan).finally(() => { this.busy = null; });
    return this.busy;
  }

  async #download({ ccys, from, to }) {
    try {
      const { rates } = await fetchEcbRates({ ccys, from, to, fetch: this.fetch });
      const today = romeDay(this.now());
      for (const ccy of ccys) {
        const got = rates[ccy] || {};
        this.rates[ccy] = { ...(this.rates[ccy] || {}), ...got };
        // today counts as downloaded only once its rate is out (the ECB publishes around 16:00 CET)
        const end = to === today && !got[today] ? shiftDay(today, -1) : to;
        const c = this.covered[ccy];
        const touches = c && c.from <= shiftDay(end, 1) && c.to >= shiftDay(from, -1);
        this.covered[ccy] = touches // joined with what was there; else the new range (it reaches today)
          ? { from: c.from < from ? c.from : from, to: c.to > end ? c.to : end }
          : { from, to: end };
      }
      this.fetchedAt = this.now();
      this.error = null;
      this.#save();
      return { updated: true, error: null };
    } catch (err) {
      this.error = `ECB rates could not be downloaded: ${err.message}`;
      return { updated: false, error: this.error };
    }
  }

  /** For the Taxes tab: where the rates come from and how far they go. */
  view() {
    return { source: 'ECB euro reference rates', fetchedAt: this.fetchedAt, covered: this.covered, error: this.error, updating: !!this.busy };
  }
}
