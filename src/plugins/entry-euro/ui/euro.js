/** Pure helpers of the entry value in euro (tested in ../test). */

// dollar stablecoins count as dollars (the same as the tax-italy plugin does)
export const AS_DOLLARS = Object.freeze({ USDT: 'USD', USDC: 'USD', BUSD: 'USD', FDUSD: 'USD', TUSD: 'USD', USDP: 'USD', DAI: 'USD' })
export const MAX_GAP_DAYS = 10 // no ECB rate on weekends and holidays: take the last one, at most this many days back

const DAY_MS = 86_400_000
export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10)

/** The currency of a row's prices ('USD', 'EUR', …) from the asset's quote currency, or null when it is not a currency. */
export function currencyOf(quote) {
  const q = String(quote || '').toUpperCase()
  const c = AS_DOLLARS[q] || q
  return /^[A-Z]{3}$/.test(c) ? c : null
}

/** The rate of `day` in a table { day: euro per unit }, else the nearest earlier one: { rate, day } or null. */
export function rateOn(rates, day) {
  if (!rates || !day) return null
  const t = Date.parse(`${day}T00:00:00Z`)
  for (let i = 0; i <= MAX_GAP_DAYS; i++) {
    const d = dayOf(t - i * DAY_MS)
    if (rates[d] > 0) return { rate: rates[d], day: d }
  }
  return null
}

/**
 * The entry value in euro of a positions-table row (client/src/ledger.js ledgerRows): size x entry price, then
 * - in euro already: as it is;
 * - a euro paper account with the rate the bot used for that buy (`fx` of broker stocks): that rate;
 * - else the ECB rate of the day it was opened (`table` = { rates } or { fixed }).
 * Answer { value, how: 'euro' | 'account' | 'ecb' | 'fixed', rateDay } or { value: null, why }.
 */
export function entryEuro(row, { ccy, account, table, fx = null } = {}) {
  const amount = Number(row?.qty) * Number(row?.entry)
  if (!(amount > 0)) return { value: null, why: 'no size or entry price' }
  if (!ccy) return { value: null, why: 'the price is not in a currency' }
  if (ccy === 'EUR') return { value: amount, how: 'euro' }
  if (account === 'EUR' && fx > 0) return { value: amount * fx, how: 'account' }
  if (!table) return { value: null, why: 'loading the euro rate' }
  if (table.fixed > 0) return { value: amount * table.fixed, how: 'fixed' }
  if (!row.openedAt) return { value: null, why: 'the opening day is not known' }
  const r = rateOn(table.rates, dayOf(row.openedAt))
  if (!r) return { value: null, why: table.error || `no ECB ${ccy} rate for ${dayOf(row.openedAt)} yet` }
  return { value: amount * r.rate, how: 'ecb', rateDay: r.day }
}

/** The pointing text of the value: how it was worked out. */
export function howText(answer, ccy) {
  if (answer.value === null) return answer.why
  if (answer.how === 'euro') return 'Size x entry price'
  if (answer.how === 'account') return 'Size x entry price, at the rate the paper account used for this buy'
  if (answer.how === 'fixed') return `Size x entry price, at a fixed ${ccy} rate (demo)`
  return `Size x entry price, at the ECB ${ccy} rate of ${answer.rateDay}`
}
