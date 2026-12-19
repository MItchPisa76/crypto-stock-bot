/** Words for the year-end duties on the Taxes tab (pure, tested in test/duty_text.test.js). */
import { money } from '../../../../client/src/format.js'

/** "1,234.50 €", "−5.00 €", "–" for nothing. */
export const eur = (v) => (v === null || v === undefined ? '–' : `${v < 0 ? '−' : ''}${money(Math.abs(v))} €`)

/** "IVAFE", "IVAFE (current account)", "Crypto tax (IVCA)". */
export function dutyName(line) {
  if (!line.duty) return 'None: monitoring only'
  if (line.duty === 'ivca') return 'Crypto tax (IVCA)'
  return line.kind === 'account' ? 'IVAFE (current account)' : 'IVAFE'
}

/** "2025-03-01 to 2025-09-01, 185 days", or "365 days" for a line entered by hand. */
export function heldText(line) {
  const days = `${line.days} ${line.days === 1 ? 'day' : 'days'}`
  return line.startDay && line.endDay ? `${line.startDay} to ${line.endDay}, ${days}` : days
}

/** The file name the server gives, from its Content-Disposition header; a plain one when it has none. */
export function fileNameOf(header, fallback = 'taxes.csv') {
  const m = /filename="([^"]+)"/.exec(header || '')
  return m ? m[1] : fallback
}

/** What a filled-in row becomes, or null while something needed is missing. */
export function holdingFrom(d) {
  const num = (v) => (v === '' || v === null || v === undefined ? undefined : Number(v))
  const h = { kind: d.kind, year: Number(d.year), label: d.label.trim(), country: d.country.trim(), startValue: num(d.startValue), endValue: num(d.endValue), days: num(d.days), sharePct: num(d.sharePct) ?? 100 }
  if (!h.label || !(h.startValue >= 0) || !(h.endValue >= 0) || !Number.isInteger(h.days)) return null
  if (d.kind === 'account') {
    h.averageBalance = num(d.averageBalance)
    if (!(h.averageBalance >= 0)) return null
    if (num(d.maxValue) !== undefined) h.maxValue = num(d.maxValue)
  }
  return h
}
