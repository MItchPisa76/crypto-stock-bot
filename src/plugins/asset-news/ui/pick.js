/**
 * Pure helpers of the asset-news plugin (tested in test/pick.test.js): the shown asset's headlines out of the
 * core GET /api/news answer, and the choices kept in this browser.
 */
export const PREFS_KEY = 'bot-asset-news'
export const LIMITS = [3, 5, 10]
export const DEFAULT_PREFS = Object.freeze({ shown: true, limit: 5 })

/** The saved text as clean choices: anything unknown falls back to the default. */
export function normalizePrefs(raw) {
  let p = {}
  try { p = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {} } catch { p = {} }
  return {
    shown: typeof p.shown === 'boolean' ? p.shown : DEFAULT_PREFS.shown,
    limit: LIMITS.includes(p.limit) ? p.limit : DEFAULT_PREFS.limit,
  }
}

/**
 * The asset's news: `{ key, score, count, block, total, items }`. `key` = the news key the core uses for it
 * (ticker or coin; null = no news for this kind of asset), `items` = the newest `limit` headlines with this
 * asset's own score (`sentiment`, `relevance`, `event`; null while not scored yet).
 */
export function assetNews(news, assetId, limit = DEFAULT_PREFS.limit) {
  const row = (news?.assets || []).find((a) => a.id === assetId)
  const key = row?.key || null
  if (!key) return { key: null, score: null, count: 0, block: false, total: 0, items: [] }
  const mine = (news.headlines || []).filter((h) => h.scores && key in h.scores)
    .sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0))
  return {
    key,
    score: row.score ?? null,
    count: row.count || 0,
    block: !!row.block,
    total: mine.length,
    items: mine.slice(0, limit).map((h) => ({
      id: h.id, headline: h.headline, url: h.url || null, publisher: h.publisher || null, publishedAt: h.publishedAt,
      score: h.scores[key] || null,
    })),
  }
}

/** "3 min ago", "5 h ago", else null (the caller shows the date). */
export function agoText(now, t) {
  if (!t) return null
  const m = Math.round((now - t) / 60000)
  if (m < 1) return 'just now'
  if (m < 90) return `${m} min ago`
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`
  return null
}

/**
 * The same head without the headlines, from the status alone (`status.news.scores[id]` = { score, count, block },
 * null = no news for this kind of asset): used while the strip is hidden, so nothing is fetched then.
 */
export function summaryOf(scores, assetId) {
  const s = scores?.[assetId]
  if (!s) return { key: null, score: null, count: 0, block: false, total: null, items: [] }
  return { key: true, score: s.score ?? null, count: s.count || 0, block: !!s.block, total: null, items: [] }
}

/** The line in the strip's head: the news score now and how many headlines it comes from (`total` null = unknown). */
export function headText(n) {
  if (!n.key) return 'No news for this kind of asset'
  if (n.total === 0 || (n.total === null && !n.count)) return 'No recent headlines'
  const score = n.score === null ? '' : `news score ${n.score > 0 ? '+' : n.score < 0 ? '−' : ''}${Math.abs(n.score).toFixed(2)}`
  if (n.total === null) return score ? `${score[0].toUpperCase()}${score.slice(1)} from ${n.count} ${n.count === 1 ? 'headline' : 'headlines'}` : 'News'
  return [`${n.total} ${n.total === 1 ? 'headline' : 'headlines'}`, score].filter(Boolean).join(', ')
}
