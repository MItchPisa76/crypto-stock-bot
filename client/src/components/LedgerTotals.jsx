import { currencyFor, signedMoney, money, tone } from '../format.js'
import { ledgerTotals } from '../ledger.js'

/** One line of the totals; nothing when it counts no row. */
function Line({ part, sign, label }) {
  if (!part.count) return null
  return (
    <tr>
      <th scope="row">{label} <span className="ledger__totals-count">({part.count})</span></th>
      <td className={`num ${tone(part.gross)}`}>{signedMoney(part.gross)} {sign}</td>
      <td className="num">{money(part.buyFees)} {sign}</td>
      <td className="num">{money(part.sellFees)} {sign}</td>
      <td className={`num ${tone(part.net)}`}><strong>{signedMoney(part.net)} {sign}</strong></td>
    </tr>
  )
}

/**
 * The strip above the positions history: for paper and for real money (and each currency), the trade profit before
 * fees, the buy and sell fees and the net profit, of the closed trades and of the open positions (if sold now).
 * Counts only the rows the filters show.
 */
export default function LedgerTotals({ rows }) {
  const groups = ledgerTotals(rows, (r) => currencyFor(r.symbol, r.trade?.ccy))
  if (!groups.length) return null
  return (
    <div className="tablewrap ledger__totals">
      <table>
        <thead>
          <tr>
            <th>Totals</th>
            <th className="num" title="Price move x size, before any fee">Trade profit</th>
            <th className="num">Buy fees</th>
            <th className="num" title="Open positions: about what selling now would cost">Sell fees</th>
            <th className="num" title="Trade profit minus the buy and sell fees">Net profit</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const who = g.money === 'real' ? 'Real money' : 'Paper'
            const cur = groups.filter((x) => x.money === g.money).length > 1 ? ` in ${g.sign}` : ''
            return [
              <Line key={`${g.money}${g.sign}closed`} part={g.closed} sign={g.sign} label={`${who}${cur}, closed`} />,
              <Line key={`${g.money}${g.sign}open`} part={g.open} sign={g.sign} label={`${who}${cur}, open (if sold now)`} />,
            ]
          })}
        </tbody>
      </table>
    </div>
  )
}
