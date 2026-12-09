import { dateTime, moneyIn, usd, priceIn, pct, signedIn, splitId, tone, REASONS, dirSign } from '../format.js'
import { activeStop, STOP_KIND_SHORT } from '../stops.js'

/** The stop cell: the stop the bot really uses now, with its kind when it moved (stop-display plugin). */
function StopCell({ p, current }) {
  const s = current ? activeStop(p) : null
  if (!s || s.kind === 'stop-loss') return <>{p.stop ? priceIn(p.stop, p.symbol) : 'Off'}</>
  return <span title={p.stop ? `First stop-loss ${priceIn(p.stop, p.symbol)}` : undefined}>{priceIn(s.price, p.symbol)} <span className="chip chip--loss">{STOP_KIND_SHORT[s.kind]}</span></span>
}

/** currentStop: show the stop the bot really uses now, trailing included (stop-display plugin). */
/** Fees of one position: paid on the buy, and about what selling now would cost (paper only). In the account currency. */
function FeeCell({ p }) {
  if (p.entryFee === undefined) return '–'
  return (
    <>
      {usd(p.entryFee)} paid
      {p.sellFee > 0 && <div className="cell__sub">+ about {usd(p.sellFee)} to sell</div>}
    </>
  )
}

export function PositionsTable({ positions, symbols, onClose, currentStop = false }) {
  if (!positions.length) {
    return (
      <div className="empty">
        <strong>No open positions</strong>
        When the bot buys something, or you open a position yourself, you will see its size, stop-loss and target here.
      </div>
    )
  }
  const last = Object.fromEntries(symbols.map((s) => [s.symbol, s.lastPrice]))
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Asset</th><th className="num">Size</th><th className="num" title="Bought at (a short: sold at)">Entry</th><th className="num">Now</th>
            <th className="num">Profit</th><th className="num" title="Paid when buying, and about what selling now would cost">Fees</th><th className="num">Stop-loss</th><th className="num">Target</th><th className="num">Leverage</th><th />
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => {
            const now = last[p.symbol]
            const pnl = now ? (now - p.entry) * p.qty * dirSign(p) : null
            return (
              <tr key={p.symbol}>
                <td><strong>{splitId(p.symbol).symbol}</strong>{p.short && <> <span className="chip chip--warn" title="Sold first, bought back to close: gains when the price falls">Short</span></>}{p.live && <> <span className="chip chip--real">Real</span></>}{p.manual && <> <span className="chip">By you</span></>}</td>
                <td className="num">{p.qty.toFixed(p.qty < 1 ? 5 : 3)}</td>
                <td className="num">{priceIn(p.entry, p.symbol)}</td>
                <td className="num">{priceIn(now, p.symbol)}</td>
                <td className={`num ${tone(pnl)}`}>{signedIn(pnl, p.symbol)} ({pct(now ? ((now - p.entry) / p.entry) * 100 * p.leverage * dirSign(p) : null, 1, true)})</td>
                <td className="num"><FeeCell p={p} /></td>
                <td className="num"><StopCell p={p} current={currentStop} /></td>
                <td className="num">{p.takeProfit ? priceIn(p.takeProfit, p.symbol) : 'Off'}</td>
                <td className="num">{p.leverage}x{p.liquidation ? `, liquidated near ${priceIn(p.liquidation, p.symbol)}` : ''}</td>
                <td className="num"><button className="btn btn--small" onClick={() => onClose(p)}>Close</button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function TradesTable({ trades, onlyThis, symbolKey }) {
  const rows = onlyThis ? trades.filter((t) => t.symbol === symbolKey) : trades
  if (!rows.length) {
    return (
      <div className="empty">
        <strong>No closed trades yet</strong>
        Each finished trade shows up here with its profit and the reason it ended.
      </div>
    )
  }
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr><th>Closed</th><th>Asset</th><th className="num" title="Bought at (a short: sold at)">Entry</th><th className="num" title="Sold at (a short: bought back at)">Exit</th><th className="num">Profit</th><th className="num">Fees</th><th>Ended by</th></tr>
        </thead>
        <tbody>
          {rows.slice(0, 100).map((t, i) => (
            <tr key={i}>
              <td>{dateTime(t.exitTime)}</td>
              <td><strong>{splitId(t.symbol).symbol}</strong>{t.short && <> <span className="chip chip--warn" title="A short: sold first, bought back later">Short</span></>}{t.live && <> <span className="chip chip--real">Real</span></>}</td>
              <td className="num">{priceIn(t.entry, t.symbol)}</td>
              <td className="num">{priceIn(t.exit, t.symbol)}</td>
              <td className={`num ${tone(t.pnl)}`}>{signedIn(t.pnl, t.symbol, t.ccy)} ({pct(t.pnlPct * (t.leverage || 1), 1, true)})</td>
              <td className="num" title="Trading fees paid on the buy and the sell">{moneyIn(t.fees ?? 0, t.symbol, 2, t.ccy)}</td>
              <td><span className={`chip ${t.reason === 'stop-loss' || t.reason === 'liquidation' ? 'chip--loss' : (t.reason === 'take-profit' || t.reason === 'take-profit-run') ? 'chip--gain' : ''}`}>{REASONS[t.reason] || t.reason}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
