// Orbit view geometry (no React here, so the tests can import it).
//
// Every open position sits on the same scale, whatever its prices:
//   inner ring  = its stop-loss
//   middle ring = its buy price
//   outer ring  = its take-profit
// The price is placed linearly between the rings, so a position halfway between its buy price and its
// take-profit is halfway between the middle and the outer ring. Past the take-profit (when the bot lets
// the profit run) it moves out into the band beyond the outer ring; below the stop-loss, into the band
// inside the inner ring.

export const RINGS = { core: 46, stop: 120, buy: 195, target: 270, max: 292, min: 98 }

/** Stop-loss and take-profit used for the scale; missing ones are made symmetric around the buy price. */
export function bounds(p) {
  const entry = p.entry
  const stop = p.stop > 0 && p.stop < entry ? p.stop : null
  const target = p.takeProfit > entry ? p.takeProfit : null
  const below = stop ? entry - stop : target ? target - entry : entry * 0.02
  const above = target ? target - entry : below
  return { stop: entry - below, target: entry + above, hasStop: !!stop, hasTarget: !!target }
}

/** Radius for a price on the shared scale. */
export function radiusFor(p, last) {
  if (!(p?.entry > 0) || !(last > 0)) return RINGS.buy
  const { stop, target } = bounds(p)
  let r
  if (last >= p.entry) r = RINGS.buy + ((last - p.entry) / (target - p.entry)) * (RINGS.target - RINGS.buy)
  else r = RINGS.buy - ((p.entry - last) / (p.entry - stop)) * (RINGS.buy - RINGS.stop)
  return Math.min(RINGS.max, Math.max(RINGS.min, r))
}

/** Where the price is, in words. */
export function zoneOf(p, last) {
  if (!(last > 0)) return 'no price yet'
  const { stop, target, hasStop, hasTarget } = bounds(p)
  if (hasTarget && last >= target) return 'past the take-profit'
  if (hasStop && last <= stop) return 'at the stop-loss'
  const share = last >= p.entry ? (last - p.entry) / (target - p.entry) : (p.entry - last) / (p.entry - stop)
  const pctTxt = `${Math.round(Math.min(1, share) * 100)}%`
  return last >= p.entry ? `${pctTxt} of the way to the take-profit` : `${pctTxt} of the way to the stop-loss`
}

/** Point on a circle; angle in turns (0 = top, clockwise). */
export function point(r, turns, c = 300) {
  const a = turns * 2 * Math.PI
  return { x: c + r * Math.sin(a), y: c - r * Math.cos(a) }
}

// Lightning on each refresh: green when the price rose since the previous refresh, red when it fell,
// the same meaning as the 🟢 / 🔴 Telegram profit alerts. No change keeps the last direction.
// Colors: a green and a red close to those emoji (fixed, so they look the same in every theme).
export const BOLT_COLORS = { up: '#3fae49', down: '#e0383e' }
export const FLASH_MS = 800

/** 'up' | 'down' | null (no price yet and no earlier direction). */
export function trendOf(prev, now, last = null) {
  if (!(prev > 0) || !(now > 0) || now === prev) return last
  return now > prev ? 'up' : 'down'
}

/** Flash strength 1 -> 0 over FLASH_MS; without motion it stays at a steady 0.85. */
export function flashLevel(age, still = false) {
  if (still) return 0.85
  if (!(age >= 0) || age >= FLASH_MS) return 0
  return 1 - age / FLASH_MS
}
