/**
 * The entry value in euro under the entry price of a positions-table row (place 'ledger-entry' in the core
 * LedgerTable). Gets `row` (ledger.js ledgerRows).
 */
import { accountCurrency, money, quoteOf } from '../../../../client/src/format.js'
import { currencyOf, dayOf, entryEuro, howText } from './euro.js'
import { useRates } from './useRates.js'

export default function EntryEuro({ row }) {
  const ccy = currencyOf(quoteOf(row.symbol))
  // the rate into account money the bot used for the buy: only broker stocks have one (`ccy` set)
  const fx = row.position?.ccy ? row.position.fx : row.trade?.entryFx ?? null
  const needsTable = ccy && ccy !== 'EUR' && !(accountCurrency() === 'EUR' && fx > 0)
  const table = useRates(needsTable ? ccy : null, row.openedAt ? dayOf(row.openedAt) : null)
  const answer = entryEuro(row, { ccy, account: accountCurrency(), table, fx })
  if (answer.value === null) return answer.why === 'loading the euro rate' ? null : <div className="cell__sub" title={answer.why}>– €</div>
  return <div className="cell__sub" title={howText(answer, ccy)}>{money(answer.value)} €</div>
}
