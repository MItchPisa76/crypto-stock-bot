// What a paper trade paid besides the fees: the spread (buying at the ask, selling at the bid) and the assumed
// slippage. Both are already inside the prices and the profit, so they are shown, never subtracted again.
// Pure helpers, tested in test/trade_costs.test.js.
import { moneyIn, pct } from './format.js'

/** OANDA forex charges no commission: its fee IS half the live spread (src/fees.js). */
const feeIsSpread = (symbol) => String(symbol).startsWith('oanda:')

/** One part (`spread` or `slippage`) of both sides added up; null when a side does not know it. */
export function bothSides(buy, sell, part) {
  const a = buy?.[part]
  const b = sell?.[part]
  return a === null || a === undefined || b === null || b === undefined ? null : a + b
}

/** The spread of one side in words: "0.03 $ (0.060% spread)", or why there is none. */
export function spreadText(costs, symbol, { live = false, ccy } = {}) {
  if (feeIsSpread(symbol)) return 'inside the fee (half the spread)'
  if (live) return 'inside the real price'
  if (costs?.spread === null || costs?.spread === undefined) return 'not known'
  return `${moneyIn(costs.spread, symbol, 2, ccy)} (${pct(costs.spreadPct * 100, 3)} spread)`
}

/** Fees, spread and slippage of both sides together: { total, complete }, complete = the spread is known (or is the fee). */
export function allCosts({ fees, spread, slippage, symbol }) {
  return { total: (fees || 0) + (spread || 0) + (slippage || 0), complete: spread !== null || feeIsSpread(symbol) }
}

/** The rows of a trade's dialog about the costs inside its prices; none for a trade from before they were kept. */
export function costRows({ buy, sell, symbol, fees, live = false, ccy, open = false }) {
  if (!live && !buy && !sell && !feeIsSpread(symbol)) return []
  const rows = [
    ['Spread on the buy', spreadText(buy, symbol, { live, ccy })],
    [open ? 'Spread to sell now' : 'Spread on the sell', spreadText(sell, symbol, { live, ccy })],
  ]
  const slippage = bothSides(buy, sell, 'slippage')
  if (live || slippage === null) return rows
  const all = allCosts({ fees, spread: bothSides(buy, sell, 'spread'), slippage, symbol })
  return [
    ...rows,
    ['Slippage, assumed', moneyIn(slippage, symbol, 2, ccy)],
    ['All costs', `${moneyIn(all.total, symbol, 2, ccy)}${all.complete ? '' : ' without the spread'} (fees, spread, slippage)`],
  ]
}
