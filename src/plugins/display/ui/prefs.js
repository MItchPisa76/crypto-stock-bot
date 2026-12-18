/**
 * The display plugin's choices, kept in this browser (localStorage `bot-display`): text size, compact rows,
 * number format and clock. Pure helpers, tested in test/prefs.test.js. The defaults change nothing.
 */
export const PREFS_KEY = 'bot-display'

export const SIZES = Object.freeze([90, 100, 110, 125])
export const NUMBERS = Object.freeze([
  { value: 'auto', label: 'As this browser', locale: undefined },
  { value: 'dot', label: '1,234.56', locale: 'en-US' },
  { value: 'comma', label: '1.234,56', locale: 'de-DE' },
  { value: 'space', label: '1 234,56', locale: 'fr-FR' },
])
export const CLOCKS = Object.freeze([
  { value: 'auto', label: 'As this browser', hour12: undefined },
  { value: '24', label: '24 hours (14:05)', hour12: false },
  { value: '12', label: '12 hours (2:05 PM)', hour12: true },
])
export const DEFAULT_PREFS = Object.freeze({ textSize: 100, compact: false, numbers: 'auto', clock: 'auto' })

/** The saved text (JSON) as choices; anything unknown or broken falls back to the default. */
export function normalizePrefs(raw) {
  let p = {}
  try { p = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {} } catch { p = {} }
  if (!p || typeof p !== 'object') p = {}
  return {
    textSize: SIZES.includes(Number(p.textSize)) ? Number(p.textSize) : DEFAULT_PREFS.textSize,
    compact: p.compact === true,
    numbers: NUMBERS.some((n) => n.value === p.numbers) ? p.numbers : DEFAULT_PREFS.numbers,
    clock: CLOCKS.some((c) => c.value === p.clock) ? p.clock : DEFAULT_PREFS.clock,
  }
}

/** What format.js setDisplayFormat gets: { locale, hour12 } (undefined = the browser's way). */
export function formatOf(prefs) {
  const p = normalizePrefs(prefs)
  return { locale: NUMBERS.find((n) => n.value === p.numbers).locale, hour12: CLOCKS.find((c) => c.value === p.clock).hour12 }
}

/** The Plugins-tab recap line: "Text 110%, compact rows, 1.234,56, 24 hours" or "As the dashboard comes". */
export function recapText(prefs) {
  const p = normalizePrefs(prefs)
  const parts = []
  if (p.textSize !== 100) parts.push(`Text ${p.textSize}%`)
  if (p.compact) parts.push('compact rows')
  if (p.numbers !== 'auto') parts.push(NUMBERS.find((n) => n.value === p.numbers).label)
  if (p.clock !== 'auto') parts.push(p.clock === '24' ? '24 hours' : '12 hours')
  if (!parts.length) return 'As the dashboard comes'
  const text = parts.join(', ')
  return text[0].toUpperCase() + text.slice(1)
}
