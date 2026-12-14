// When a position's trailing stop started (trailingSince / trailingBy, set by the core: paper executor markTrailing,
// or a signal that starts a trailing stop). Shared by the charts, the Orbit and the Portfolio table, which only show
// it. No React here, so the tests can import it.
import { clock, day } from './format.js'

/** { since, by } while the position's trailing stop is on, else null. */
export function trailingOf(p) {
  return p && p.trailingSince > 0 ? { since: p.trailingSince, by: p.trailingBy || 'Trailing stop' } : null
}

/** "Trailing stop on since Dec 14 10:05 (Profit covers the fees)", or '' when it is off. */
export function trailingText(p) {
  const t = trailingOf(p)
  if (!t) return ''
  const what = t.by === 'Trailing stop' ? '' : ` (${t.by})`
  return `Trailing stop on since ${day(t.since)} ${clock(t.since)}${what}`
}

/**
 * The chart point where the trailing stop started: the first point at or after `since` (the last one when it is
 * newer than all of them); -1 when it started before the first point shown.
 */
export function trailingIndex(times, since) {
  if (!times.length || !(since > 0) || since < times[0]) return -1
  const i = times.findIndex((t) => t >= since)
  return i < 0 ? times.length - 1 : i
}

/** localStorage key of the positions table's Trailing stop tool (Portfolio view and position dialog), on unless switched off. */
export const TRAILING_KEY = 'bot-portfolio-trailing'
export const trailingToolOn = (saved) => saved !== 'off'
