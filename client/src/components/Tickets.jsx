import { countdown, priceIn, pct, splitId, SIDE_WORD } from '../format.js'

export default function Tickets({ pending, symbols, now, onApprove, onReject }) {
  if (!pending.length) return null
  const last = Object.fromEntries(symbols.map((s) => [s.symbol, s.lastPrice]))
  return (
    <section className="tickets" aria-label="Orders waiting for you">
      <h2 className="tickets__title">Waiting for your approval</h2>
      {pending.map((p) => {
        const { symbol } = splitId(p.symbol)
        const drift = last[p.symbol] ? ((last[p.symbol] - p.price) / p.price) * 100 : 0
        const left = p.expiresAt - now
        return (
          <div key={p.id} className={`ticket ticket--${p.side}`}>
            <div>
              <div className="ticket__what">{SIDE_WORD[p.side] || p.side} {symbol}{p.live && <> <span className="chip chip--real">Real money</span></>}</div>
              <div className="ticket__why">
                Signal at {priceIn(p.price, p.symbol)}, now {priceIn(last[p.symbol], p.symbol)}
                {Math.abs(drift) >= 0.3 && <> <span className="chip chip--warn">Price moved {pct(drift, 1, true)}</span></>}
              </div>
            </div>
            <div className="ticket__clock" aria-label="Time left">{countdown(left)} left</div>
            <div className="ticket__actions">
              <button className="btn btn--small" onClick={() => onReject(p)}>Skip</button>
              <button className={`btn btn--small ${p.side === 'buy' ? 'btn--gain' : 'btn--solid'}`} onClick={() => onApprove(p)}>
                Approve {p.side}
              </button>
            </div>
          </div>
        )
      })}
    </section>
  )
}
