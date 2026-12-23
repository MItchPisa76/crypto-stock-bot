/**
 * What buying `value` of an asset and selling it again at the same price costs, part by part. Pure.
 * costs = status `symbols[].costs`: { feePct, commission, sellFees, slippagePct }; spreadPct null = not known.
 * The same rules as the paper account (src/executor/paper.js).
 */
import { commissionFee, regulatorySellFee } from '../../../fees.js'

export function roundTrip({ value, price, spreadPct = null, costs }) {
  if (!(value > 0) || !(price > 0) || !costs) return null
  const qty = value / price
  const oneOrder = value * (costs.feePct || 0) + commissionFee(qty, price, costs.commission)
  const fees = 2 * oneOrder + (costs.sellFees ? regulatorySellFee(qty, price, costs.sellFees) : 0)
  const spread = value * (spreadPct || 0)
  const slippage = 2 * value * (costs.slippagePct || 0)
  const total = fees + spread + slippage
  return { fees, spread, slippage, total, pct: (total / value) * 100 }
}

/** The broker's fee per order in words. `money` = the money format of the asset. */
export function feeText(costs, money, percent) {
  if (!costs) return '–'
  const c = costs.commission
  const parts = []
  const share = (costs.feePct || 0) + (c?.pct || 0)
  if (share > 0) parts.push(percent(share * 100))
  if (c?.perShare) parts.push(`${money(c.perShare, 4)} a share`)
  if (c?.min) parts.push(parts.length ? `at least ${money(c.min)}` : money(c.min))
  return parts.length ? `${parts.join(' + ').replace(' + at least', ', at least')} per order` : 'no commission'
}
