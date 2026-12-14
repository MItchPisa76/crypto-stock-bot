/** The Stage's pure parts (tested in ../test): its favorites column and what the center chart shows. */

/**
 * The favorites column: assets marked ♥ in the assets list (status `ratings`, asset-ratings plugin), most stars
 * first, then by name. An asset with an open position leaves the column: it is in the center chart.
 */
export function favoritesOf(status) {
  const ratings = status?.ratings || {}
  const held = new Set((status?.positions || []).map((p) => p.symbol))
  return (status?.symbols || [])
    .filter((s) => ratings[s.symbol]?.favorite && !held.has(s.symbol))
    .map((s) => ({ ...s, rating: ratings[s.symbol] }))
    .sort((a, b) => (b.rating.stars || 0) - (a.rating.stars || 0) || a.symbol.localeCompare(b.symbol))
}

/** True when the ratings plugin is on (its status field exists), so the column can say how to add favorites. */
export const hasRatings = (status) => !!status && typeof status.ratings === 'object' && status.ratings !== null

/**
 * The status the center chart is drawn from: only the open positions ('all'), or only the one asset (`focusId`),
 * so the charts that draw every asset (the Orbit) leave the others out.
 */
export function focusStatus(status, focusId = null) {
  if (!status) return status
  const keep = focusId ? new Set([focusId]) : new Set((status.positions || []).map((p) => p.symbol))
  return {
    ...status,
    symbols: (status.symbols || []).filter((s) => keep.has(s.symbol)),
    positions: (status.positions || []).filter((p) => keep.has(p.symbol)),
  }
}
