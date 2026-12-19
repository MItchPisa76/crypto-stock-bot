import fs from 'fs';
import path from 'path';
import { newsKey, fetchAlpacaNews } from './sources.js';
import { mergeItems, storyId } from './dedupe.js';
import { EVENT_TYPES } from './assess.js';
import { dataDir } from '../dataDir.js';

/**
 * Historical news for backtests: a file you provide (--news) or Alpaca's news history scored by
 * Claude (--news-download). Every story keeps its publication time, and the backtester only lets
 * a decision see stories published by that candle's close.
 */

const DAY = 86_400_000;
const toMs = (v) => (typeof v === 'number' ? v : Date.parse(v));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));

/**
 * Read a news file: the bot's own cache (data/state.news.json, data/news/*.json), a JSON array,
 * or JSON lines. Simple records need: publishedAt (ISO or ms), headline, a symbol (symbols/keys/key/symbol),
 * sentiment (-1..1), and optionally relevance (default 1), event (default other), eventAt.
 * Returns stories sorted by publishedAt.
 */
export function loadNewsFile(file) {
  const text = fs.readFileSync(file, 'utf8').trim();
  let records;
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const j = JSON.parse(text);
      records = Array.isArray(j) ? j : j.items || [];
    } catch {
      records = null;
    }
  }
  if (!records) records = text.split('\n').filter(l => l.trim()).map((l, n) => {
    try { return JSON.parse(l); } catch { throw new Error(`${file}: line ${n + 1} is not JSON`); }
  });

  const items = new Map();
  records.forEach((r, n) => {
    const publishedAt = toMs(r.publishedAt ?? r.published_at ?? r.created_at ?? r.time);
    if (!Number.isFinite(publishedAt) || !r.headline) throw new Error(`${file}: record ${n + 1} needs publishedAt and headline`);
    if (r.scores && typeof r.scores === 'object') { // the bot's own format
      const id = r.id || storyId(r.headline);
      items.set(id, { ...r, id, publishedAt, keys: r.keys || Object.keys(r.scores) });
      return;
    }
    const keys = [].concat(r.keys ?? r.symbols ?? r.key ?? r.symbol ?? []).map(k => String(k).toUpperCase().split('/')[0]);
    if (!keys.length) throw new Error(`${file}: record ${n + 1} needs a symbol`);
    const score = {
      sentiment: clamp(r.sentiment, -1, 1),
      relevance: r.relevance === undefined ? 1 : clamp(r.relevance, 0, 1),
      event: EVENT_TYPES.includes(r.event) ? r.event : 'other',
      eventAt: r.eventAt ? toMs(r.eventAt) : null,
    };
    if (r.sentiment === undefined) throw new Error(`${file}: record ${n + 1} has no sentiment (score it first, or use --news-download)`);
    const id = storyId(r.headline);
    const have = items.get(id);
    if (have) { for (const k of keys) { have.scores[k] ??= score; if (!have.keys.includes(k)) have.keys.push(k); } have.publishedAt = Math.min(have.publishedAt, publishedAt); return; }
    items.set(id, { id, headline: r.headline, publishedAt, keys, scores: Object.fromEntries(keys.map(k => [k, score])) });
  });
  return [...items.values()].sort((a, b) => a.publishedAt - b.publishedAt);
}

export const newsCachePath = (asset) => path.join(dataDir(), 'news', `${newsKey(asset)}.json`);

/**
 * Download Alpaca's news for `asset` between `from` and `to` (stocks, and crypto as BTCUSD),
 * score every story once with `scorer`, and keep everything in `cacheFile` so a later run
 * (or an interrupted one) reuses it. Stops before scoring more than `opts.maxBacktestScore`.
 */
export async function downloadNewsHistory({ asset, from, to, opts, scorer, cacheFile = newsCachePath(asset), fetchFn = fetch, log = console.log }) {
  const key = newsKey(asset);
  if (!key) throw new Error(`${asset.id}: no news source for ${asset.type}`);
  const items = new Map();
  let covered = null;
  if (fs.existsSync(cacheFile)) {
    const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    for (const it of c.items || []) items.set(it.id, it);
    covered = c.covered || null;
  }
  const save = () => {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify({ key, covered, items: [...items.values()].sort((a, b) => a.publishedAt - b.publishedAt) }));
  };

  // fetch only the part of [from, to] not downloaded before, a month at a time
  const ranges = [];
  if (!covered) ranges.push([from, to]);
  else {
    if (from < covered.from) ranges.push([from, covered.from]);
    if (to > covered.to) ranges.push([covered.to, to]);
  }
  for (const [a, b] of ranges) {
    for (let t = a; t < b; t += 30 * DAY) {
      const end = Math.min(b, t + 30 * DAY);
      const raw = await fetchAlpacaNews({ keys: [key], type: asset.type, start: t, end, limit: 50, maxPages: 200, opts, fetchFn });
      mergeItems(items, raw);
      log(`  news ${new Date(t).toISOString().slice(0, 10)}..${new Date(end).toISOString().slice(0, 10)}: ${raw.length} headlines`);
    }
    covered = { from: Math.min(a, covered?.from ?? a), to: Math.max(b, covered?.to ?? b) };
    save();
  }

  const stale = (s) => !s || (s.by && scorer.name && s.by !== scorer.name); // not scored, or by the other scorer
  const todo = [...items.values()].filter(it => stale(it.scores?.[key]) && it.publishedAt >= from && it.publishedAt <= to);
  if (scorer.paid !== false && todo.length > opts.maxBacktestScore) {
    throw new Error(`${todo.length} headlines need scoring, more than NEWS_MAX_BACKTEST_SCORE (${opts.maxBacktestScore}). Use fewer --days or raise the limit (each headline is one short Claude scoring entry).`);
  }
  if (todo.length) {
    if (!scorer.configured) throw new Error('Scoring headlines with Claude needs ANTHROPIC_API_KEY (or use --news-scorer keywords)');
    log(`Scoring ${todo.length} headlines with ${scorer.model}...`);
    for (let i = 0; i < todo.length; i += opts.batchSize) {
      const batch = todo.slice(i, i + opts.batchSize);
      const res = await scorer.score(batch.map(it => ({ ref: it.id, key, assetType: asset.type, headline: it.headline, summary: it.summary, publishedAt: it.publishedAt, keyCount: it.keys?.length || 1 })));
      for (const it of batch) {
        const s = res.get(it.id);
        if (s) { it.scores = { ...(it.scores || {}), [key]: s }; }
      }
      save(); // keep progress
    }
  }
  return [...items.values()].filter(it => it.scores?.[key]).sort((a, b) => a.publishedAt - b.publishedAt);
}
