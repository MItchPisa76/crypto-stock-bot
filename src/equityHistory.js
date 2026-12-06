import fs from 'fs';
import path from 'path';
import logger from './logger.js';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const VERSION = 1;

/**
 * Long history of the account value for the dashboard's scrollable chart.
 * One point per minute for the last `minuteDays` days, one per hour before that, up to `maxDays`.
 * Each point keeps the last value plus the low and high inside its minute / hour: { t, v, lo, hi }.
 * Saved to its own file (not data/state.json, which is written on every change) at most once a minute.
 */
export class EquityHistory {
  constructor({ file = null, minuteDays = 7, maxDays = 730, saveEveryMs = MIN, now = () => Date.now() } = {}) {
    this.file = file;
    this.minuteDays = minuteDays;
    this.maxDays = maxDays;
    this.saveEveryMs = saveEveryMs;
    this.now = now;
    this.minutes = [];
    this.hours = [];
    this.dirty = false;
    this.savedAt = 0;
    if (file) this.load();
  }

  static #add(list, bucket, v, lo = v, hi = v) {
    const last = list[list.length - 1];
    if (last && last.t === bucket) {
      last.v = v;
      if (lo < last.lo) last.lo = lo;
      if (hi > last.hi) last.hi = hi;
    } else if (!last || bucket > last.t) {
      list.push({ t: bucket, v, lo, hi });
    } // older than the last point: ignore (clock went back)
  }

  /** Record the account value now (called on every price update; cheap). */
  record(equity, time = this.now()) {
    if (!Number.isFinite(equity)) return;
    EquityHistory.#add(this.minutes, Math.floor(time / MIN) * MIN, equity);
    this.#roll(time);
    this.dirty = true;
  }

  #roll(time) {
    const minuteCut = time - this.minuteDays * DAY;
    let n = 0;
    while (n < this.minutes.length && this.minutes[n].t < minuteCut) {
      const p = this.minutes[n++];
      EquityHistory.#add(this.hours, Math.floor(p.t / HOUR) * HOUR, p.v, p.lo, p.hi);
    }
    if (n) this.minutes.splice(0, n);
    const cut = time - this.maxDays * DAY;
    let h = 0;
    while (h < this.hours.length && this.hours[h].t < cut) h++;
    if (h) this.hours.splice(0, h);
  }

  /** Bring in the short history saved by older versions ({ time, equity }). */
  importPoints(points = []) {
    if (this.minutes.length || this.hours.length) return;
    for (const p of points) if (p && Number.isFinite(p.time)) this.record(p.equity, p.time);
  }

  /** Keep a copy (state.history-<time>.json) before starting over. */
  backup() {
    if (!this.file || !fs.existsSync(this.file)) return null;
    const copy = this.file.replace(/(\.json)?$/, `-${new Date(this.now()).toISOString().replace(/[:.]/g, '-')}.json`);
    try { fs.copyFileSync(this.file, copy); return copy; } catch (err) { logger.error(`Could not back up ${this.file}: ${err.message}`); return null; }
  }

  reset() {
    this.minutes = [];
    this.hours = [];
    this.dirty = true;
  }

  bounds() {
    const first = this.hours[0] || this.minutes[0];
    const last = this.minutes[this.minutes.length - 1] || this.hours[this.hours.length - 1];
    return { first: first?.t ?? null, last: last?.t ?? null, count: this.hours.length + this.minutes.length };
  }

  /**
   * Points between `from` and `to` (plus the one just before and just after, so lines reach the edges),
   * merged into at most `maxPoints` buckets that keep the last value and the low/high.
   */
  range(from = -Infinity, to = Infinity, maxPoints = 1000) {
    const all = this.hours.concat(this.minutes);
    let i = 0;
    while (i < all.length && all[i].t < from) i++;
    let j = i;
    while (j < all.length && all[j].t <= to) j++;
    const pts = all.slice(Math.max(0, i - 1), Math.min(all.length, j + 1));
    maxPoints = Math.max(10, Math.min(5000, Math.floor(maxPoints) || 1000));
    if (pts.length <= maxPoints) return pts.map(p => ({ ...p }));
    const lo = Math.max(from, pts[0].t);
    const hi = Math.min(to, pts[pts.length - 1].t);
    const width = Math.max(1, (hi - lo) / maxPoints);
    const out = [];
    for (const p of pts) {
      const b = p.t < lo ? lo - width : p.t > hi ? hi + width : lo + Math.floor((p.t - lo) / width) * width;
      const last = out[out.length - 1];
      if (last && last.b === b) {
        last.t = p.t; last.v = p.v;
        if (p.lo < last.lo) last.lo = p.lo;
        if (p.hi > last.hi) last.hi = p.hi;
      } else out.push({ b, t: p.t, v: p.v, lo: p.lo, hi: p.hi });
    }
    return out.map(({ b, ...p }) => p);
  }

  load() {
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (d?.version !== VERSION) return;
      const ok = (p) => p && Number.isFinite(p.t) && Number.isFinite(p.v);
      this.minutes = (d.minutes || []).filter(ok);
      this.hours = (d.hours || []).filter(ok);
      this.savedAt = this.now();
    } catch { /* no history yet */ }
  }

  save() {
    if (!this.file || !this.dirty) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: VERSION, savedAt: this.now(), minutes: this.minutes, hours: this.hours }));
      fs.renameSync(tmp, this.file);
      this.dirty = false;
      this.savedAt = this.now();
    } catch (err) {
      logger.error(`Could not save the account history: ${err.message}`);
    }
  }

  /** Save if something changed and the last write is at least `saveEveryMs` old. */
  saveIfDue() {
    if (this.dirty && this.now() - this.savedAt >= this.saveEveryMs) this.save();
  }
}

export default EquityHistory;
