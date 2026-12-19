/**
 * Words for the After Italian tax panel under the strategy comparison (ui/BacktestTax.jsx).
 */

/** "+12.3%" / "−4.5%" */
export const pctText = (v) => (Number.isFinite(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%` : '–')

/** "2025: 120.00 € tax; 2026: 0.00 € tax (80.00 € of earlier losses used)" (eurText formats money). */
export const yearsText = (years, eurText) => (years || [])
  .map((y) => `${y.year}: ${eurText(y.tax)} tax${y.used > 0 ? ` (${eurText(y.used)} of earlier losses used)` : ''}`)
  .join('; ')

/** The sentence when a different strategy comes first once the tax is counted, else null. */
export function firstNote(taxed, eurText) {
  if (!taxed || !taxed.firstBefore || taxed.firstBefore === taxed.firstAfter) return null
  const of = (name) => taxed.rows.find((r) => r.name === name)
  const before = of(taxed.firstBefore)
  const after = of(taxed.firstAfter)
  return `${after.label} comes first after tax, ${before.label} before it: ${before.label} pays ${eurText(before.tax)} in tax on ${eurText(before.profit)}, ${after.label} ${eurText(after.tax)} on ${eurText(after.profit)}.`
}
