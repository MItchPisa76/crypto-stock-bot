// Rings of the orbit preview in the Open a position form (no React here, so tests can import it).
//
// Unlike the Orbit tab (one shared scale, so every position has the same rings), the preview draws the real
// distances from the price: a wider stop-loss is a smaller inner ring, a farther take-profit a bigger outer
// ring. One scale for both sides, so the picture is not stretched. A short is drawn the same way: towards the
// stop is inside, towards the take-profit outside, whatever side of the price they are on.

export const PREVIEW = { half: 160, buy: 92, max: 150, min: 26 }

/**
 * The levels of a position about to be opened, from the form's values. Each: { key, label, price, pct, side }
 * where side 'gain' is outside the buy ring and 'loss' inside; `active` marks the stop the bot would sell at
 * first (the closer of the stop-loss and the trailing stop). Fees covered is an estimate from the fee rate
 * (the bot also counts slippage, so the real one is a little farther).
 */
export function previewLevels({ price, short = false, stopPct = 0, takeProfitPct = 0, trailPct = 0, feePct = 0, liquidationPrice = null }) {
  if (!(price > 0)) return []
  const toward = (pct, gain) => price * (1 + ((gain ? 1 : -1) * (short ? -1 : 1)) * pct) // gain side: up for a long, down for a short
  const levels = []
  if (takeProfitPct > 0) levels.push({ key: 'target', label: 'Take-profit', price: toward(takeProfitPct, true), side: 'gain' })
  if (feePct > 0) {
    const be = short ? (price * (1 - feePct)) / (1 + feePct) : (price * (1 + feePct)) / (1 - feePct)
    levels.push({ key: 'fees', label: 'Fees covered (about)', price: be, side: 'gain' })
  }
  if (stopPct > 0) levels.push({ key: 'stop', label: 'Stop-loss', price: toward(stopPct, false), side: 'loss' })
  if (trailPct > 0) levels.push({ key: 'trail', label: 'Trailing stop', price: toward(trailPct, false), side: 'loss' })
  if (liquidationPrice > 0) levels.push({ key: 'liq', label: 'Liquidation', price: liquidationPrice, side: 'loss' })
  for (const l of levels) l.pct = (l.price - price) / price
  const stops = levels.filter((l) => l.key === 'stop' || l.key === 'trail')
  const first = stops.sort((a, b) => Math.abs(a.pct) - Math.abs(b.pct))[0]
  if (first) first.active = true
  return levels
}

/**
 * Radius of each level on one scale: the farthest level on either side just fits. The liquidation does not set
 * the scale while a stop exists (a short's can be ~100% away and would squeeze the rest into the middle):
 * beyond the scale it is drawn at the inner edge, `far: true`; its price stays in the list.
 */
export function previewRadii(levels) {
  const scale = previewScale(levels)
  return levels.map((l) => {
    const r = PREVIEW.buy + (l.side === 'gain' ? 1 : -1) * Math.abs(l.pct) * scale
    return r < PREVIEW.min - 8 ? { ...l, r: PREVIEW.min - 8, far: true } : { ...l, r }
  })
}

/** Pixels per 100% of price move: the farthest level on either side just fits (0 when there is no level). */
export function previewScale(levels) {
  const hasStop = levels.some((l) => l.key === 'stop' || l.key === 'trail')
  const sized = levels.filter((l) => !(hasStop && l.key === 'liq'))
  const dist = (side) => Math.max(0, ...sized.filter((l) => l.side === side).map((l) => Math.abs(l.pct)))
  const up = dist('gain')
  const down = dist('loss')
  const room = [up > 0 ? (PREVIEW.max - PREVIEW.buy) / up : Infinity, down > 0 ? (PREVIEW.buy - PREVIEW.min) / down : Infinity]
  const k = Math.min(...room)
  return Number.isFinite(k) ? k : 0
}

/** With no stop or take-profit to set the scale, a 2% move reaches the edge (so the live price still moves). */
const FALLBACK_SCALE = (PREVIEW.max - PREVIEW.buy) / 0.02

/**
 * Where the live price sits while the form is open: the middle ring is the form's price (from when the dialog
 * opened or the asset, leverage or direction changed), the planet moves out as the trade would gain (up for a
 * buy, down for a short) and in as it would lose, on the same scale as the rings. Returns { r, pct, gain }
 * (pct = the move in the trade's favour), or null without both prices. Kept just inside and outside the drawing.
 */
export function livePlace({ price, livePrice, short = false }, levels) {
  if (!(price > 0) || !(livePrice > 0)) return null
  const pct = ((livePrice - price) / price) * (short ? -1 : 1)
  const scale = previewScale(levels) || FALLBACK_SCALE
  const r = Math.min(PREVIEW.max + 6, Math.max(PREVIEW.min - 8, PREVIEW.buy + pct * scale))
  return { r, pct, gain: pct > 0 ? true : pct < 0 ? false : null }
}
