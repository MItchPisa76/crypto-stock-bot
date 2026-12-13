// The stop a position really sells at now (dashboard copy of activeStop in src/risk/stops.js: same rule
// as the paper executor and the live desk). No React here, so the tests can import it.

// a paper position keeps its trailing level (trailStop), moved only in 0.2% steps like real money
// (copy of steppedTrail in src/risk/stops.js); older saves and real money use the plain level
const TRAIL_STEP = 0.002
function trailOf(p, plain) {
  if (p.trailStop === undefined) return plain
  const was = p.trailStop ?? null
  if (p.short) {
    const now = Math.min(p.stop > 0 ? p.stop : Infinity, was ?? Infinity)
    return plain < now * (1 - TRAIL_STEP) ? plain : was
  }
  const now = Math.max(p.stop > 0 ? p.stop : 0, was ?? 0)
  return plain > now * (1 + TRAIL_STEP) ? plain : was
}

/**
 * The highest of the fixed stop-loss, the trailing stop (highest price minus trailingStopPct) and, once
 * the take-profit was reached, the run level (runHigh minus takeProfitRunPct, never below the take-profit).
 * A short (p.short) is the mirror: the lowest of them, above the price (see shortStop).
 * Returns { price, kind: 'stop-loss' | 'trailing-stop' | 'take-profit-run' } or null.
 */
export function activeStop(p) {
  if (p.short) return shortStop(p)
  let best = p.stop > 0 ? { price: p.stop, kind: 'stop-loss' } : null
  if (p.trailingStopPct > 0 && p.highest > 0) {
    const trail = trailOf(p, p.highest * (1 - p.trailingStopPct))
    if (trail > 0 && (!best || trail > best.price)) best = { price: trail, kind: 'trailing-stop' }
  }
  if (p.runHigh > 0 && p.takeProfit > 0) {
    const run = Math.max(p.takeProfit, p.runHigh * (1 - (p.takeProfitRunPct || 0)))
    if (!best || run >= best.price) best = { price: run, kind: 'take-profit-run' }
  }
  return best
}

/** A short's stop (trade-cfd plugin): the lowest of the fixed stop, the trailing stop (lowest price plus
 * trailingStopPct) and the run level (runLow plus takeProfitRunPct, never above the take-profit), as the executor. */
function shortStop(p) {
  let best = p.stop > 0 ? { price: p.stop, kind: 'stop-loss' } : null
  if (p.trailingStopPct > 0 && p.lowest > 0) {
    const trail = trailOf(p, p.lowest * (1 + p.trailingStopPct))
    if (trail > 0 && (!best || trail < best.price)) best = { price: trail, kind: 'trailing-stop' }
  }
  if (p.runLow > 0 && p.takeProfit > 0) {
    const run = Math.min(p.takeProfit, p.runLow * (1 + (p.takeProfitRunPct || 0)))
    if (!best || run <= best.price) best = { price: run, kind: 'take-profit-run' }
  }
  return best
}

/** True when the stop can move (a trailing stop, or letting the profit run past the take-profit). */
export const stopMoves = (p) => p.trailingStopPct > 0 || p.runHigh > 0 || p.runLow > 0

/**
 * The stop over time for the price chart: one value per chart point from the buy on (null before), using
 * the highest close since the buy (a short: the lowest). The chart only has closes, so past steps can sit a
 * little low (a short: high); the last point is the stop the bot really uses now.
 */
export function stopSteps(points, p) {
  const out = new Array(points.length).fill(null)
  let high = p.entry
  let low = p.entry
  let lastIdx = -1
  points.forEach((pt, i) => {
    if (pt.time < (p.openedAt ?? 0) || !(pt.price > 0)) return
    high = Math.max(high, pt.price)
    low = Math.min(low, pt.price)
    const s = activeStop({ ...p, highest: high, lowest: low, runHigh: null, runLow: null }) // the run level is only known now (last point)
    out[i] = s ? s.price : null
    lastIdx = i
  })
  const now = activeStop(p)
  if (lastIdx >= 0 && now) out[lastIdx] = now.price
  // a long's stop only rises, a short's only falls
  const worse = p.short ? (a, b) => a > b : (a, b) => a < b
  for (let i = 1; i < out.length; i++) if (out[i] !== null && out[i - 1] !== null && worse(out[i], out[i - 1])) out[i] = out[i - 1]
  return out
}

export const STOP_KIND_NAMES = { 'stop-loss': 'Stop-loss', 'trailing-stop': 'Trailing stop', 'take-profit-run': 'Sells on a drop at' }
/** The chart label of the current stop; a short buys back on a rise. */
export const stopKindName = (kind, short) => (short && kind === 'take-profit-run' ? 'Buys back on a rise at' : STOP_KIND_NAMES[kind])
export const STOP_KIND_SHORT = { 'stop-loss': 'stop-loss', 'trailing-stop': 'trailing', 'take-profit-run': 'after the take-profit' }
