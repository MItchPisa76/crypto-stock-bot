// The stop a position really sells at now (dashboard copy of activeStop in src/risk/stops.js: same rule
// as the paper executor and the live desk). No React here, so the tests can import it.

/**
 * The highest of the fixed stop-loss, the trailing stop (highest price minus trailingStopPct) and, once
 * the take-profit was reached, the run level (runHigh minus takeProfitRunPct, never below the take-profit).
 * Returns { price, kind: 'stop-loss' | 'trailing-stop' | 'take-profit-run' } or null.
 */
export function activeStop(p) {
  let best = p.stop > 0 ? { price: p.stop, kind: 'stop-loss' } : null
  if (p.trailingStopPct > 0 && p.highest > 0) {
    const trail = p.highest * (1 - p.trailingStopPct)
    if (!best || trail > best.price) best = { price: trail, kind: 'trailing-stop' }
  }
  if (p.runHigh > 0 && p.takeProfit > 0) {
    const run = Math.max(p.takeProfit, p.runHigh * (1 - (p.takeProfitRunPct || 0)))
    if (!best || run >= best.price) best = { price: run, kind: 'take-profit-run' }
  }
  return best
}

/** True when the stop can move (a trailing stop, or letting the profit run past the take-profit). */
export const stopMoves = (p) => p.trailingStopPct > 0 || p.runHigh > 0

/**
 * The stop over time for the price chart: one value per chart point from the buy on (null before), using
 * the highest close since the buy. The chart only has closes, so past steps can sit a little low; the
 * last point is the stop the bot really uses now.
 */
export function stopSteps(points, p) {
  const out = new Array(points.length).fill(null)
  let high = p.entry
  let lastIdx = -1
  points.forEach((pt, i) => {
    if (pt.time < (p.openedAt ?? 0) || !(pt.price > 0)) return
    high = Math.max(high, pt.price)
    const s = activeStop({ ...p, highest: high, runHigh: null }) // the run level is only known now (last point)
    out[i] = s ? s.price : null
    lastIdx = i
  })
  const now = activeStop(p)
  if (lastIdx >= 0 && now) out[lastIdx] = now.price
  // never down: a stop only rises
  for (let i = 1; i < out.length; i++) if (out[i] !== null && out[i - 1] !== null && out[i] < out[i - 1]) out[i] = out[i - 1]
  return out
}

export const STOP_KIND_NAMES = { 'stop-loss': 'Stop-loss', 'trailing-stop': 'Trailing stop', 'take-profit-run': 'Sells on a drop at' }
export const STOP_KIND_SHORT = { 'stop-loss': 'stop-loss', 'trailing-stop': 'trailing', 'take-profit-run': 'after the take-profit' }
