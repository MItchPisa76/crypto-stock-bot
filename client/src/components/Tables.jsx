// Table cells shared by the Portfolio table (LedgerTable.jsx).
import SignalWhy from './SignalWhy.jsx'
import { usd, priceIn } from '../format.js'
import { activeStop, STOP_KIND_SHORT } from '../stops.js'
import { trailingOf, trailingText } from '../trailing.js'
import { carryFeeOf, carryFeeText } from '../ledger.js'

/** The stop cell: the stop the bot really uses now, with its kind when it moved (stop-display plugin). */
export function StopCell({ p, current, trailing = false }) {
  const s = current ? activeStop(p) : null
  // trailing (stop-display plugin): a chip while the position's trailing stop is on (client/src/trailing.js)
  const mark = trailing && trailingOf(p) ? <> <span className="chip chip--warn" title={trailingText(p)}>Trailing</span></> : null
  // the signal that moved the stop-loss, by name and with its values (signals plugin; paper and real)
  const by = p.stopBy ? <SignalWhy signal={p.stopBy.signal} note={p.stopBy.note} /> : null
  if (!s || s.kind === 'stop-loss') return <>{p.stop ? priceIn(p.stop, p.symbol) : 'Off'}{by}{mark}</>
  return <span title={p.stop ? `First stop-loss ${priceIn(p.stop, p.symbol)}` : undefined}>{priceIn(s.price, p.symbol)} <span className="chip chip--loss">{STOP_KIND_SHORT[s.kind]}</span>{mark}</span>
}

/**
 * Fees of one position: paid on the buy, about what selling now would cost (paper only), and the overnight fees charged
 * so far (real eToro CFDs and shorts). In the account currency.
 */
export function FeeCell({ p }) {
  if (p.entryFee === undefined) return '–'
  return (
    <>
      {usd(p.entryFee)} paid
      {p.sellFee > 0 && <div className="cell__sub">+ about {usd(p.sellFee)} to sell</div>}
      {carryFeeOf(p) !== null && <div className="cell__sub">{carryFeeText(carryFeeOf(p), usd)}</div>}
    </>
  )
}
