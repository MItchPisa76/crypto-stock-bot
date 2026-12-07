/** Helpers shared by the broker adapters. */

/** A number from untrusted broker data: finite or null (strings like "12.5" are accepted). */
export function toNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(v.trim())) return Number(v);
  return null;
}

/** A short, printable string from untrusted data. */
export function toText(v, max = 120) {
  return typeof v === 'string' ? v.replace(/[^\x20-\x7E -￿]/g, '').slice(0, max) : '';
}

/** Valid OHLCV candles only, oldest first, no duplicates. */
export function cleanBars(bars) {
  const seen = new Set();
  return bars
    .filter(c => c && Number.isFinite(c.timestamp) && [c.open, c.high, c.low, c.close].every(x => Number.isFinite(x) && x > 0) && c.high >= c.low)
    .filter(c => (seen.has(c.timestamp) ? false : seen.add(c.timestamp)))
    .sort((a, b) => a.timestamp - b.timestamp);
}

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * Spaces out calls (at least `minMs` apart, one at a time) and waits when the broker says it is
 * rate limited (`pause(ms)`, from a 429 or a "remaining 0" header).
 */
export class RateGate {
  constructor({ minMs = 0, now = () => Date.now(), wait = sleep } = {}) {
    this.minMs = minMs;
    this.now = now;
    this.wait = wait;
    this.chain = Promise.resolve();
    this.last = -Infinity;
    this.until = 0;
  }

  pause(ms) { this.until = Math.max(this.until, this.now() + Math.max(0, ms)); }

  run(fn) {
    const job = this.chain.then(async () => {
      const t = this.now();
      const ready = Math.max(this.last + this.minMs, this.until);
      if (ready > t) await this.wait(ready - t);
      this.last = this.now();
      return fn();
    });
    this.chain = job.catch(() => {});
    return job;
  }
}

/** Remember values for `ttlMs` (instrument lookups, clocks). */
export class TtlCache {
  constructor(ttlMs, now = () => Date.now()) { this.ttl = ttlMs; this.now = now; this.map = new Map(); }
  get(k) { const e = this.map.get(k); if (!e || this.now() - e.at > this.ttl) return undefined; return e.v; }
  set(k, v) { this.map.set(k, { v, at: this.now() }); return v; }
  async wrap(k, fn) { const hit = this.get(k); if (hit !== undefined) return hit; return this.set(k, await fn()); }
}

/** fetch with a timeout; errors never include headers (keys, signatures, tokens). */
export async function fetchWithTimeout(fetchFn, url, opts = {}, ms = 15_000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetchFn(url, { ...opts, signal: ctl.signal });
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error(`no answer within ${ms / 1000} s`);
    throw new Error(err?.cause?.code || err?.message || 'network error');
  } finally {
    clearTimeout(t);
  }
}

/** Whole shares a cost buys (never more than the cost). */
export const wholeShares = (cost, price) => (price > 0 ? Math.floor(cost / price + 1e-9) : 0);
