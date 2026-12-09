import { priceIn, pct, splitId, venueName, tone, dirSign } from '../format.js'
import { calendarText } from './Calendar.jsx'

export default function Watchlist({ symbols, positions, selected, onSelect, onAdd }) {
  const posBy = Object.fromEntries((positions || []).map((p) => [p.symbol, p]))
  return (
    <nav className="watch" aria-label="Assets">
      <h2 className="watch__title">Assets</h2>
      <ul className="watch__list">
        {symbols.map((s) => {
          const { venue, symbol } = splitId(s.symbol)
          const pos = posBy[s.symbol]
          const pnl = pos && s.lastPrice ? ((s.lastPrice - pos.entry) / pos.entry) * 100 * pos.leverage * dirSign(pos) : null
          return (
            <li key={s.symbol}>
              <button className="asset" aria-current={selected === s.symbol} onClick={() => onSelect(s.symbol)}>
                <span className={`dot ${s.error ? 'dot--off' : s.connected ? 'dot--on' : 'dot--warn'}`} aria-hidden="true" />
                <span className="asset__name">{symbol}{s.live && <> <span className="chip chip--real" title="Trades with real money">Real</span></>}</span>
                <span className="asset__price">{s.lastPrice ? priceIn(s.lastPrice, s.symbol) : '–'}</span>
                <span className="asset__sub">{venueName(venue)}, {s.timeframe}</span>
                <span className="asset__tag">
                  {pos ? (
                    <span className={`chip chip--${pnl >= 0 ? 'gain' : 'loss'}`}>{pos.short ? 'Short' : 'In position'} {pct(pnl, 1, true)}</span>
                  ) : s.lastSignal === 'buy' && s.calendar && !s.calendar.allow ? (
                    <span className="chip chip--warn" title={calendarText(s.calendar)}>Buy signal, blocked</span>
                  ) : s.lastSignal === 'buy' ? (
                    <span className="chip chip--gain">Buy signal</span>
                  ) : s.lastSignal === 'sell' ? (
                    <span className="chip chip--loss">Sell signal</span>
                  ) : s.lastSignal === 'short' ? (
                    <span className="chip chip--loss">Short signal</span>
                  ) : (
                    <span className={tone(0)}>No signal</span>
                  )}
                </span>
                {s.lastSignal === 'buy' && !pos && calendarText(s.calendar) && <span className="asset__cal">{calendarText(s.calendar)}</span>}
                {s.error && <span className="asset__err">Could not load: {s.error}</span>}
              </button>
            </li>
          )
        })}
      </ul>
      <div className="watch__add"><button className="btn btn--small" onClick={onAdd}>Add asset</button></div>
    </nav>
  )
}
