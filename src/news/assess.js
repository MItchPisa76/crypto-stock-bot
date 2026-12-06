/**
 * Per-asset news score and buy check, shared by the live bot and the backtester.
 * Only headlines published at or before `now` count, so a replay never looks ahead.
 */

const HOUR = 3_600_000;
const DATED_EVENT_SCAN = 14 * 24 * HOUR; // a dated event (earnings on the 5th) may be announced up to two weeks ahead

export const EVENT_TYPES = [
  'earnings', 'guidance', 'merger_acquisition', 'regulation', 'lawsuit', 'security_breach', 'delisting',
  'bankruptcy', 'fraud', 'macro', 'central_bank', 'token_unlock', 'listing', 'partnership', 'product',
  'analyst_rating', 'outage', 'other',
];

/** Index of the first item with publishedAt >= t (items sorted by publishedAt). */
function lowerBound(items, t) {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].publishedAt < t) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/**
 * @param items  stories sorted by publishedAt, each with scores[key] = { sentiment, relevance, event, eventAt }
 * @param key    news key (AAPL, BTC)
 * @param opts   { lookbackHours, halfLifeHours, minRelevance, minWeight, minScore, highRiskHours, highRiskEvents }
 * Returns { key, score (-1..1 or null), weight, count, highRisk: {event, headline, at, publishedAt} | null, block: reason | null, top: [...] }
 */
export function assessNews(items, key, now, opts) {
  const from = now - opts.lookbackHours * HOUR;
  const end = lowerBound(items, now + 1); // published <= now
  const halfLife = Math.max(0.1, opts.halfLifeHours) * HOUR;
  const riskWindow = (opts.highRiskHours || 0) * HOUR;
  const risky = new Set(opts.highRiskEvents || []);
  let sw = 0;
  let w = 0;
  let count = 0;
  let highRisk = null;
  const used = [];

  for (let i = lowerBound(items, Math.min(from, now - DATED_EVENT_SCAN)); i < end; i++) {
    const it = items[i];
    const s = it.scores?.[key];
    if (!s || !(s.relevance >= opts.minRelevance)) continue;
    if (it.publishedAt < from) { // too old for the score: only a dated high-risk event still counts
      if (riskWindow > 0 && risky.has(s.event) && Number.isFinite(s.eventAt) && Math.abs(s.eventAt - now) <= riskWindow
        && (!highRisk || Math.abs(s.eventAt - now) < Math.abs(highRisk.at - now))) {
        highRisk = { event: s.event, headline: it.headline, at: s.eventAt, publishedAt: it.publishedAt, dated: true };
      }
      continue;
    }
    const weight = s.relevance * 0.5 ** ((now - it.publishedAt) / halfLife);
    sw += weight * s.sentiment;
    w += weight;
    count++;
    used.push({ id: it.id, headline: it.headline, publishedAt: it.publishedAt, sentiment: s.sentiment, relevance: s.relevance, event: s.event, weight });

    if (riskWindow > 0 && risky.has(s.event)) {
      // a dated event (earnings on the 5th) counts within N hours before or after it; an undated one from its publication
      const at = Number.isFinite(s.eventAt) ? s.eventAt : it.publishedAt;
      const near = Number.isFinite(s.eventAt) ? Math.abs(at - now) <= riskWindow : now - at <= riskWindow;
      if (near && (!highRisk || Math.abs(at - now) < Math.abs(highRisk.at - now))) {
        highRisk = { event: s.event, headline: it.headline, at, publishedAt: it.publishedAt, dated: Number.isFinite(s.eventAt) };
      }
    }
  }

  const score = w > 0 ? sw / w : null;
  let block = null;
  if (highRisk) block = `high-risk news: ${highRisk.event.replace(/_/g, ' ')} (${highRisk.headline})`;
  else if (score !== null && w >= opts.minWeight && score < opts.minScore) block = `news score ${score.toFixed(2)} is below ${opts.minScore}`;
  used.sort((a, b) => b.weight - a.weight);
  return { key, score, weight: w, count, highRisk, block, top: used.slice(0, 5) };
}
