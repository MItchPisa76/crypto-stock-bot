/**
 * Pure helpers for the "After tax" part of the Taxes tab (ui/AfterTaxPanel.jsx and the sales list).
 */

/** The key that ties a sale in the report to its after-tax figures: asset + time of the sale. */
export const saleKey = (l) => `${l.id}|${l.closedAt}`

/** sales (GET /api/taxes afterTax.sales) -> { key: sale } */
export const sharesByKey = (sales) => Object.fromEntries((sales || []).map((s) => [saleKey(s), s]))

/** "21.5% of the profit" or null when there was no profit. */
export const taxPctText = (pct) => (pct === null || pct === undefined ? null : `${String(pct).replace(/\.0+$/, '')}% of the profit`)

/** What a losing sale did to the tax: "lowered the tax by 12.30 €" (eurText formats the money). */
export const savedText = (saved, eurText) => (saved > 0 ? `lowered the tax by ${eurText(saved)}` : null)
