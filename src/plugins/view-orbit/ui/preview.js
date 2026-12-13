// Rings of the orbit preview in the Open a position form (no React here, so tests can import it).
//
// Like the Orbit view, the preview has four fixed rings: stop-loss, the start price (middle), fees covered and
// take-profit, and a price is placed in proportion between the two rings around it (their prices are in the list
// and on the rings' labels). A short is drawn the same way: towards the stop is inside, towards the take-profit
// outside, whatever side of the price they are on.

export const PREVIEW = { half: 160, buy: 92, max: 150, min: 26 }
export const PREVIEW_RINGS = { stop: 50, buy: PREVIEW.buy, fees: 112, target: 142 }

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
 * The rings drawn in the preview: stop-loss, fees covered and take-profit around the middle ring (the price when
 * the form opened). The trailing stop and the liquidation stay in the list under it, not as rings.
 */
export const RING_KEYS = ['stop', 'fees', 'target']
export const ringLevels = (levels) => levels.filter((l) => RING_KEYS.includes(l.key))

/**
 * The radius of a move from the start price (`pct`, in the trade's favour: + = it would gain), in proportion
 * between the fixed rings around it. Missing levels: a stop or take-profit mirrors the other (2% when neither),
 * and without fees covered (or fees past the take-profit) the gain side goes straight to the take-profit ring.
 * Past the outer rings the same pace goes on; kept just inside and outside the drawing.
 */
export function pctRadius(pct, levels) {
  const dist = (key) => Math.abs(levels.find((l) => l.key === key)?.pct || 0)
  const R = PREVIEW_RINGS
  const stop = dist('stop') || dist('target') || 0.02
  const target = dist('target') || stop
  const fees = dist('fees') < target ? dist('fees') : 0
  let r
  if (pct < 0) r = R.buy - (-pct / stop) * (R.buy - R.stop)
  else if (fees && pct < fees) r = R.buy + (pct / fees) * (R.fees - R.buy)
  else if (fees) r = R.fees + ((pct - fees) / (target - fees)) * (R.target - R.fees)
  else r = R.buy + (pct / target) * (R.target - R.buy)
  return Math.min(PREVIEW.max + 6, Math.max(PREVIEW.min - 8, r))
}

/** Each level with its radius: the stop-loss, fees covered and take-profit on their fixed rings. */
export function previewRadii(levels) {
  return levels.map((l) => ({ ...l, r: pctRadius(l.side === 'gain' ? Math.abs(l.pct) : -Math.abs(l.pct), levels) }))
}

/**
 * Where the live price sits while the form is open: the middle ring is the form's price (from when the dialog
 * opened or the asset, leverage or direction changed), the planet moves out as the trade would gain (up for a
 * buy, down for a short) and in as it would lose, between the same rings. Returns { r, pct, gain }
 * (pct = the move in the trade's favour), or null without both prices.
 */
export function livePlace({ price, livePrice, short = false }, levels) {
  if (!(price > 0) || !(livePrice > 0)) return null
  const pct = ((livePrice - price) / price) * (short ? -1 : 1)
  return { r: pctRadius(pct, levels), pct, gain: pct > 0 ? true : pct < 0 ? false : null }
}

/** The preview turns once every 24 s (orbit.css .orbitprev__spin): the tail maps time to angle at that speed. */
export const PREVIEW_TURN_MS = 24_000

/**
 * The tail of the live price in the preview, since the form opened: points { x, y } around the centre (0, 0),
 * oldest first, ending at the planet (which sits at angle 0, on the right). The group turns clockwise, so the
 * past lies counter-clockwise behind it. Times map to angles like the Orbit view (orbit.js tailScale).
 */
export function previewTail(samples, { now, since, draft, levels, tailScale }) {
  const k = tailScale(now - since, PREVIEW_TURN_MS)
  if (!k) return []
  const polar = []
  for (const p of samples) {
    if (p.t < since || p.t > now) continue
    const place = livePlace({ price: draft.price, livePrice: p.price, short: draft.short }, levels)
    if (place) polar.push({ r: place.r, deg: (now - p.t) * k })
  }
  // fill the gaps along the circle (a live update can come seconds after the last), as in the Orbit view
  const out = []
  polar.forEach((to, i) => {
    const from = polar[i - 1] || to
    const steps = i === 0 ? 1 : Math.max(1, Math.ceil(Math.abs(to.deg - from.deg) / 3))
    for (let j = 1; j <= steps; j++) {
      const f = j / steps
      const r = from.r + (to.r - from.r) * f
      const a = ((from.deg + (to.deg - from.deg) * f) * Math.PI) / 180
      out.push({ x: r * Math.cos(a), y: -r * Math.sin(a) })
    }
  })
  return out
}
