import crypto from 'crypto';

/** Headline reduced to words: case, punctuation, "BREAKING:" and source tags removed. */
export function normalizeHeadline(h) {
  return String(h)
    .toLowerCase()
    .replace(/^\s*(breaking|update|updated|exclusive|just in)\s*[:\-–]\s*/i, '')
    .replace(/\s[-–|]\s[^-–|]{2,40}$/, '') // " - Reuters", " | CoinDesk"
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Same story from several sources (or fetched twice) gets the same id. */
export const storyId = (headline) => crypto.createHash('sha1').update(normalizeHeadline(headline)).digest('hex').slice(0, 16);

/**
 * Merge raw items into `items` (Map id -> item). A story seen again adds its asset keys and keeps
 * the EARLIEST publication time (the first moment it was public: matters for the no-look-ahead replay).
 * Returns the number of new stories.
 */
export function mergeItems(items, raw) {
  let added = 0;
  for (const r of raw) {
    if (!r.headline || !Number.isFinite(r.publishedAt)) continue;
    const id = storyId(r.headline);
    const have = items.get(id);
    if (!have) {
      items.set(id, { id, source: r.source, sourceIds: [`${r.source}:${r.sourceId}`], keys: [...r.keys], headline: r.headline, summary: r.summary || '', url: r.url || '', publisher: r.publisher || '', publishedAt: r.publishedAt, scores: {} });
      added++;
      continue;
    }
    for (const k of r.keys) if (!have.keys.includes(k)) have.keys.push(k);
    const sid = `${r.source}:${r.sourceId}`;
    if (!have.sourceIds.includes(sid)) have.sourceIds.push(sid);
    if (r.publishedAt < have.publishedAt) have.publishedAt = r.publishedAt;
    if (!have.summary && r.summary) have.summary = r.summary;
  }
  return added;
}
