/**
 * What the position signals did while a position was open (signals plugin): one line per signal with how many
 * times it answered, moved the stop, asked to sell or kept the position, and its last note. `stats` = a closed
 * trade's `signalStats` or an open position's `signalLog`. Nothing without any (older trades, plugin off).
 */
import { dateTime, noteText } from '../format.js'
import { signalRows } from '../tradeSignals.js'

export default function TradeSignals({ stats, title = 'Signals during the trade' }) {
  const rows = signalRows(stats)
  if (!rows.length) return null
  return (
    <section className="trade-signals" aria-label={title}>
      <h4 className="trade-signals__title">{title}</h4>
      <ul className="trade-signals__list">
        {rows.map((r) => (
          <li key={r.id}>
            <span className="chip chip--signal">{r.label}</span> {r.text}
            {r.last ? <span className="cell__sub">last {dateTime(r.last)}{noteText(r.label, r.note) ? `: ${noteText(r.label, r.note)}` : ''}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
