/**
 * Pure geometry of the trade chart (no React, so the tests can import it): the time and price range to draw,
 * the part of the line inside the trade, and a few evenly spaced time labels.
 */
import { localTime } from '../../../../client/src/format.js'

/**
 * The trade's open and close on the candle clock (the times of the price points): a closed row of ledger.js keeps
 * the buy candle as openedAt and the sell's clock time as closedAt; the sell candle (trade.exitTime) matches the
 * points better. In order, whatever the clocks say.
 */
export function timesOf(row) {
  const open = row.trade?.entryTime ?? row.openedAt
  const close = row.trade?.exitTime ?? row.closedAt
  return { ...row, openedAt: Math.min(open, close), closedAt: Math.max(open, close) }
}

/** { from, to, lo, hi } around the points and the trade's buy and sell prices, with a little room above and below. */
export function rangeOf(points, trade) {
  const times = [...points.map((p) => p.t), trade.openedAt, trade.closedAt].filter(Number.isFinite)
  const prices = [...points.map((p) => p.price), trade.entry, trade.exit].filter(Number.isFinite)
  const from = Math.min(...times)
  const to = Math.max(...times)
  let lo = Math.min(...prices)
  let hi = Math.max(...prices)
  const room = (hi - lo || hi * 0.01 || 1) * 0.08
  lo -= room
  hi += room
  return { from, to: to > from ? to : from + 1, lo, hi }
}

/** The points from the open to the close (the held part, drawn bold), with the trade's own prices at both ends. */
export function heldPart(points, trade) {
  const inside = points.filter((p) => p.t > trade.openedAt && p.t < trade.closedAt)
  return [{ t: trade.openedAt, price: trade.entry }, ...inside, { t: trade.closedAt, price: trade.exit }]
}

/** `count` time labels spread over [from, to]: dates for a long span, clock times for a short one. */
export function timeLabels(from, to, count = 5) {
  const long = to - from > 2 * 24 * 3600_000
  const opts = long ? { month: 'short', day: 'numeric' } : { hour: '2-digit', minute: '2-digit' }
  return Array.from({ length: count }, (_, i) => {
    const t = from + ((to - from) * (i + 0.5)) / count
    return { t, label: localTime(t, opts) }
  })
}
