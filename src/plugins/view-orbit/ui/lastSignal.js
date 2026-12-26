// The latest signal of an asset in words, for the Orbit's descriptions (no React here, so the tests can import it).
// It comes from three places, the newest wins: the strategy's own last signal (`seen` = status.symbols[].signalSeen),
// the signal that opened the position (`openedBy`) and what the position signals answered since (`signalLog`).
import { SIDE_WORD, dateTime, noteText } from '../../../../client/src/format.js'
import { openedText } from '../../../../client/src/tradeSignals.js'

/** A signal's note, or null when it only repeats its name ("sell signal"). */
const extraNote = ({ label, note }) => (note?.toLowerCase() === label.toLowerCase() ? null : noteText(label, note))

/** -> { label, time, note } or null when no signal is known. `p` = the open position, if any. */
export function lastSignal(seen, p = null) {
  const found = []
  if (seen && SIDE_WORD[seen.side]) found.push({ label: `${SIDE_WORD[seen.side]} signal`, time: seen.time, note: null })
  // a position opened by hand is not a signal
  if (p?.openedBy && p.openedBy.how !== 'manual' && openedText(p.openedBy, p.short)) {
    found.push({ label: openedText(p.openedBy, p.short).text, time: p.openedAt, note: 'Opened this position' })
  }
  for (const e of Object.values(p?.signalLog || {})) if (e?.last > 0) found.push({ label: e.label, time: e.last, note: extraNote(e) })
  // at the same moment the later one in the list says more (the position's own answer to a sell signal)
  return found.reduce((best, x) => (!best || x.time >= best.time ? x : best), null)
}

/** "Last signal: Sell signal, Dec 26, 14:05", or that none came yet. */
export const lastSignalText = (s) => (s ? `Last signal: ${s.label}, ${dateTime(s.time)}` : 'Last signal: none yet')
