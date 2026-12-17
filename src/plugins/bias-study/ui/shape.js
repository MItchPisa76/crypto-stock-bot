/**
 * Pure helpers of the Bias view (no React, so the tests can import them): the saved choice of slot kind and
 * sub-periods, the value range, the axis labels, which slots a window covers and the plain words of a slot.
 */
export const PREFS_KEY = 'bot-bias' // this browser: { kind, parts }

export const KIND_CHOICES = [
  { id: 'hour', label: 'Hours', title: 'Hour of the day, in market time' },
  { id: 'week', label: 'Week', title: 'Weekday and hour, Monday 00:00 first' },
  { id: 'monthDay', label: 'Days of month', title: 'Trading day of the month (1 = first trading day)' },
  { id: 'month', label: 'Months', title: 'Month of the year (study only)' },
]
export const PART_CHOICES = [2, 3, 4]
// the sub-period curves: theme colors, so light and dark mode both work
export const PART_STYLES = [
  { color: 'var(--fast)', dash: '5 3' },
  { color: 'var(--slow)', dash: '5 3' },
  { color: 'var(--warn)', dash: '2 3' },
  { color: 'var(--ink-3)', dash: '2 3' },
]

/** The saved text -> { kind, parts }; anything unknown -> hours, two halves. */
export function normalizeChoice(raw) {
  let o = null
  try { o = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw } catch { o = null }
  const kind = KIND_CHOICES.some((k) => k.id === o?.kind) ? o.kind : 'hour'
  const parts = PART_CHOICES.includes(Number(o?.parts)) ? Number(o.parts) : 2
  return { kind, parts }
}

/** { lo, hi } around the values and 0, with a little room; a flat list gets a small span. */
export function valueRange(values) {
  const v = values.filter(Number.isFinite)
  let lo = Math.min(0, ...v)
  let hi = Math.max(0, ...v)
  if (hi - lo < 1e-9) { lo -= 0.01; hi += 0.01 }
  const pad = (hi - lo) * 0.08
  return { lo: lo - pad, hi: hi + pad }
}

const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The slots that get an axis label, with a short label: [{ slot, text }]. `narrow` = fewer labels (phones). */
export function axisLabels(kind, slots, narrow = false) {
  if (kind === 'hour') return slots.filter((s) => s % (narrow ? 6 : 3) === 0).map((s) => ({ slot: s, text: `${String(s).padStart(2, '0')}:00` }))
  if (kind === 'week') return slots.filter((s) => s % 24 === 0).map((s) => ({ slot: s, text: SHORT_DAYS[s / 24] }))
  if (kind === 'month') return slots.filter((s) => !narrow || s % 2 === 1).map((s) => ({ slot: s, text: SHORT_MONTHS[s - 1] }))
  return slots.filter((s) => s === 1 || s % (narrow ? 5 : 2) === (narrow ? 0 : 1)).map((s) => ({ slot: s, text: String(s) }))
}

/** True when `slot` is inside the window (start in, end out; it may wrap). Same rule as core src/calendar/slots.js inWindow. */
export function inWindow(slot, w) {
  if (!w || slot === null || slot === undefined) return false
  return w.start <= w.end ? slot >= w.start && slot < w.end : slot >= w.start || slot < w.end
}

export const pctText = (x, d = 3) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(d)} %`)

const WHY = { few: 'too few observations to trust', sign: 'the sign changes between sub-periods' }

/** One slot in plain words, for the line under the chart. */
export function slotText(study, i) {
  const s = study.slots[i]
  if (!s) return ''
  const parts = study.parts.map((p, k) => `part ${k + 1} ${pctText(p.slots[i]?.mean)}`).join(', ')
  const stable = s.unstable ? `unstable: ${WHY[s.why]}` : 'stable'
  return `${s.label}: ${pctText(s.mean)} on average (${s.n} times); ${parts}; ${stable}.`
}

/** 'gain' | 'loss' | 'neutral' for a verdict chip. */
export const verdictTone = (v) => (v === 'helps' ? 'gain' : v === 'hurts' ? 'loss' : 'neutral')

/** "Long" / "Short" + the window label, or null. */
export const windowText = (w) => (w ? `${w.side === 'short' ? 'Short' : 'Long'} ${w.label}` : null)
