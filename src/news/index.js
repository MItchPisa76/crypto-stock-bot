import fs from 'fs';
import path from 'path';
import logger from '../logger.js';
import { newsKey, fetchAlpacaNews } from './sources.js';
import { mergeItems, storyId } from './dedupe.js';
import { assessNews } from './assess.js';
import { makeScorers, pickScorer } from './scorer.js';
import { demoNews } from './demo.js';

export { newsKey } from './sources.js';
export { assessNews, EVENT_TYPES } from './assess.js';

const HOUR = 3_600_000;
const KEEP_MS = 14 * 24 * HOUR; // stories kept in the cache (and shown) for two weeks
const MAX_BLOCKED = 50;

/**
 * News desk: fetches headlines for the bot's assets, de-duplicates them, scores each new
 * (story, asset) pair once (Claude or the keyword rules), caches everything in `file`, and answers
 * "may this asset be bought now?" with a decaying per-asset score.
 *
 * Off unless `opts.enabled`. Source: Alpaca news for stocks and crypto (ALPACA keys). Forex has no news. Demo mode uses made-up, pre-scored headlines.
 */
export class NewsDesk {
  /**
   * @param opts      config.news plus { alpacaKey, alpacaSecret }
   * @param limits    () => { filter, minScore, highRiskHours, scorer } (runtime settings)
   * @param scorer    a fixed scorer (tests); otherwise Claude or the keyword rules, as chosen
   */
  constructor({ opts, limits = () => ({}), file = null, demo = false, scorer = null, fetchFn = fetch, now = () => Date.now() }) {
    this.opts = opts;
    this.limits = limits;
    this.file = file;
    this.demo = demo;
    this.fetchFn = fetchFn;
    this.now = now;
    this.fixedScorer = scorer;
    this.scorers = makeScorers(opts);
    this.items = new Map(); // story id -> story
    this.sorted = null; // cache of stories sorted by publishedAt
    this.blocked = []; // buys blocked by news, newest first
    this.lastFetch = {}; // news key -> ms of the last successful fetch
    this.lastRefreshAt = null;
    this.errors = {}; // source -> { message, at }
    this.scoredTimes = []; // for the hourly cost guard
    this.timer = null;
    this.refreshing = null;
    this.load();
  }

  get enabled() { return !!this.opts.enabled; }

  /** "auto", "claude" or "keywords" (dashboard setting over NEWS_SCORER). */
  get scorerChoice() { return this.limits()?.scorer ?? this.opts.scorer ?? 'auto'; }

  /** The scorer in use now. */
  get scorer() { return this.fixedScorer || pickScorer(this.scorerChoice, this.scorers); }

  /** Runtime thresholds merged over the configured ones. */
  thresholds() {
    const l = this.limits() || {};
    return {
      filter: l.filter ?? this.opts.filter,
      minScore: l.minScore ?? this.opts.minScore,
      highRiskHours: l.highRiskHours ?? this.opts.highRiskHours,
      lookbackHours: this.opts.lookbackHours,
      halfLifeHours: this.opts.halfLifeHours,
      minRelevance: this.opts.minRelevance,
      minWeight: this.opts.minWeight,
      highRiskEvents: this.opts.highRiskEvents,
    };
  }

  // ---------- cache file ----------

  load() {
    if (!this.file || !fs.existsSync(this.file)) return;
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const it of s.items || []) if (it.id && Number.isFinite(it.publishedAt)) this.items.set(it.id, { scores: {}, ...it });
      this.blocked = Array.isArray(s.blocked) ? s.blocked.slice(0, MAX_BLOCKED) : [];
      this.lastFetch = s.lastFetch || {};
      this.sorted = null;
    } catch (err) {
      logger.error(`[NEWS] could not read ${this.file}: ${err.message}`);
    }
  }

  save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ savedAt: this.now(), lastFetch: this.lastFetch, blocked: this.blocked, items: this.list() }));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      logger.error(`[NEWS] could not save ${this.file}: ${err.message}`);
    }
  }

  /** Stories sorted by publication time, oldest first. */
  list() {
    if (!this.sorted) this.sorted = [...this.items.values()].sort((a, b) => a.publishedAt - b.publishedAt);
    return this.sorted;
  }

  #prune() {
    const cut = this.now() - KEEP_MS;
    for (const [id, it] of this.items) if (it.publishedAt < cut) this.items.delete(id);
    this.sorted = null;
  }

  // ---------- fetching and scoring ----------

  start(getAssets, everyMs = this.opts.refreshMinutes * 60_000) {
    if (!this.enabled || this.timer) return;
    const run = () => this.refresh(getAssets()).catch((err) => logger.error(`[NEWS] ${err.message}`));
    run();
    this.timer = setInterval(run, Math.max(60_000, everyMs));
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  /** Fetch new headlines for these assets, then score what is new. One refresh at a time. */
  refresh(assets) {
    if (!this.enabled) return Promise.resolve({ added: 0, scored: 0 });
    if (!this.refreshing) this.refreshing = this.#refresh(assets).finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  async #refresh(assets) {
    const now = this.now();
    const byType = { stock: new Set(), crypto: new Set() };
    const typeOf = {};
    for (const a of assets) {
      const k = newsKey(a);
      if (k && byType[a.type]) { byType[a.type].add(k); typeOf[k] = a.type; }
    }
    let added = 0;

    if (this.demo) {
      const demo = demoNews([...byType.stock, ...byType.crypto], typeOf, now);
      added += mergeItems(this.items, demo);
      for (const d of demo) {
        const it = this.items.get(storyId(d.headline));
        if (it) for (const k of d.keys) it.scores[k] ??= d.scores[k];
      }
    } else {
      const since = (keys) => Math.max(now - this.opts.lookbackHours * HOUR, Math.min(...keys.map(k => this.lastFetch[k] ?? 0)) - 5 * 60_000);
      const jobs = [];
      if (byType.stock.size) {
        const keys = [...byType.stock];
        jobs.push(['alpaca', keys, () => fetchAlpacaNews({ keys, type: 'stock', start: since(keys), end: now, opts: this.opts, fetchFn: this.fetchFn })]);
      }
      if (byType.crypto.size) {
        const keys = [...byType.crypto];
        jobs.push(['alpacaCrypto', keys, () => fetchAlpacaNews({ keys, type: 'crypto', start: since(keys), end: now, opts: this.opts, fetchFn: this.fetchFn })]);
      }
      for (const [source, keys, job] of jobs) {
        try {
          const raw = await job();
          added += mergeItems(this.items, raw);
          for (const k of keys) this.lastFetch[k] = now;
          delete this.errors[source];
        } catch (err) {
          this.errors[source] = { message: err.message, at: now };
          logger.warn(`[NEWS] ${source}: ${err.message}`);
        }
      }
    }
    this.sorted = null;
    const scored = this.demo ? 0 : await this.scorePending(typeOf);
    this.#prune();
    this.lastRefreshAt = now;
    this.save();
    if (added || scored) logger.info(`[NEWS] ${added} new headline(s), ${scored} scored`);
    return { added, scored };
  }

  /**
   * (story, asset) pairs to score, newest first, within the lookback window: not scored yet, or scored
   * by the other scorer (after you switch, recent headlines are scored again by the one you chose).
   */
  pending(typeOf = {}) {
    const from = this.now() - this.opts.lookbackHours * HOUR;
    const by = this.scorer.name;
    const out = [];
    for (const it of [...this.list()].reverse()) {
      if (it.publishedAt < from) break;
      for (const k of it.keys) {
        const s = it.scores[k];
        if (!s || (by && s.by && s.by !== by)) out.push({ ref: `${it.id}|${k}`, id: it.id, key: k, assetType: typeOf[k] || 'stock', headline: it.headline, summary: it.summary, publishedAt: it.publishedAt, keyCount: it.keys.length });
      }
    }
    return out;
  }

  /** Score pending pairs in batches, within the hourly cost guard. Returns how many were scored. */
  async scorePending(typeOf) {
    const now = this.now();
    const scorer = this.scorer;
    this.scoredTimes = this.scoredTimes.filter(t => t > now - HOUR);
    const room = scorer.paid === false ? Infinity : Math.max(0, this.opts.maxScoredPerHour - this.scoredTimes.length); // the cost guard is for Claude
    const todo = this.pending(typeOf).slice(0, room);
    if (!todo.length) return 0;
    if (!scorer.configured) {
      this.errors.claude = { message: 'Set ANTHROPIC_API_KEY to score headlines with Claude, or choose the built-in keyword rules', at: now };
      return 0;
    }
    let scored = 0;
    for (let i = 0; i < todo.length; i += this.opts.batchSize) {
      const batch = todo.slice(i, i + this.opts.batchSize);
      try {
        const res = await scorer.score(batch);
        for (const p of batch) {
          const s = res.get(p.ref);
          if (s) { this.items.get(p.id).scores[p.key] = s; scored++; if (scorer.paid !== false) this.scoredTimes.push(now); }
        }
        delete this.errors.claude;
      } catch (err) {
        this.errors.claude = { message: err.message, at: now };
        break; // try again on the next refresh
      }
    }
    return scored;
  }

  // ---------- the filter ----------

  /** Score and buy check for an asset now. */
  assess(asset, now = this.now()) {
    const key = newsKey(asset);
    if (!key) return { key: null, score: null, weight: 0, count: 0, highRisk: null, block: null, top: [] };
    return assessNews(this.list(), key, now, this.thresholds());
  }

  /** Reason to block a buy of `asset` now, or null (always null while news or the filter is off). */
  blockReason(asset, now = this.now()) {
    if (!this.enabled || !this.thresholds().filter) return null;
    return this.assess(asset, now).block;
  }

  recordBlocked(entry) {
    this.blocked.unshift({ at: this.now(), ...entry });
    if (this.blocked.length > MAX_BLOCKED) this.blocked.length = MAX_BLOCKED;
  }

  // ---------- dashboard ----------

  /** Short status for the main status payload. */
  summary(assets) {
    if (!this.enabled) return { enabled: false };
    const t = this.thresholds();
    return {
      enabled: true,
      filter: t.filter,
      scores: Object.fromEntries(assets.map(a => {
        const r = this.assess(a);
        return [a.id, r.key ? { score: r.score, count: r.count, block: r.block } : null];
      })),
      blockedCount: this.blocked.length,
    };
  }

  /** Everything the News tab shows. */
  status(assets) {
    const t = this.thresholds();
    const keys = new Map(assets.map(a => [newsKey(a), a]).filter(([k]) => k));
    return {
      enabled: this.enabled,
      demo: this.demo,
      thresholds: t,
      sources: {
        alpaca: { configured: !!(this.opts.alpacaKey && this.opts.alpacaSecret), error: this.errors.alpaca || null },
        alpacaCrypto: { configured: !!(this.opts.alpacaKey && this.opts.alpacaSecret), error: this.errors.alpacaCrypto || null },
      },
      scorer: { ...this.scorer.status(), choice: this.scorerChoice, claudeConfigured: this.scorers.claude.configured, error: this.scorer.name === 'claude' ? this.errors.claude || null : null, pending: this.enabled ? this.pending().length : 0 },
      lastRefreshAt: this.lastRefreshAt,
      assets: assets.map(a => {
        const r = this.assess(a);
        return { id: a.id, key: r.key, score: r.score, weight: r.weight, count: r.count, highRisk: r.highRisk, block: r.block };
      }),
      headlines: [...this.list()].reverse().filter(it => it.keys.some(k => keys.has(k))).slice(0, 60).map(it => ({
        id: it.id, headline: it.headline, url: it.url, publisher: it.publisher, source: it.source, publishedAt: it.publishedAt,
        scores: Object.fromEntries(it.keys.filter(k => keys.has(k)).map(k => [k, it.scores[k] || null])),
      })),
      blocked: this.blocked,
    };
  }
}
