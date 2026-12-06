import { dateTime, money, price, pct, signedMoney, splitId, tone, REASONS } from '../format.js'

export function PositionsTable({ positions, symbols, onClose }) {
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
            <th>Asset</th><th className="num">Size</th><th className="num">Bought at</th><th className="num">Now</th>
            <th className="num">Profit</th><th className="num">Stop-loss</th><th className="num">Target</th><th className="num">Leverage</th><th />
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => {
            const now = last[p.symbol]
            const pnl = now ? (now - p.entry) * p.qty : null
            return (
              <tr key={p.symbol}>
                <td><strong>{splitId(p.symbol).symbol}</strong>{p.live && <> <span className="chip chip--real">Real</span></>}{p.manual && <> <span className="chip">By you</span></>}</td>
                <td className="num">{p.qty.toFixed(p.qty < 1 ? 5 : 3)}</td>
                <td className="num">{price(p.entry)}</td>
                <td className="num">{price(now)}</td>
                <td className={`num ${tone(pnl)}`}>{signedMoney(pnl)} ({pct(now ? ((now - p.entry) / p.entry) * 100 * p.leverage : null, 1, true)})</td>
                <td className="num">{p.stop ? price(p.stop) : 'Off'}</td>
                <td className="num">{p.takeProfit ? price(p.takeProfit) : 'Off'}</td>
                <td className="num">{p.leverage}x{p.liquidation ? `, liquidated near ${price(p.liquidation)}` : ''}</td>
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
          <tr><th>Closed</th><th>Asset</th><th className="num">Bought at</th><th className="num">Sold at</th><th className="num">Profit</th><th className="num">Fees</th><th>Ended by</th></tr>
        </thead>
        <tbody>
          {rows.slice(0, 100).map((t, i) => (
            <tr key={i}>
              <td>{dateTime(t.exitTime)}</td>
              <td><strong>{splitId(t.symbol).symbol}</strong>{t.live && <> <span className="chip chip--real">Real</span></>}</td>
              <td className="num">{price(t.entry)}</td>
              <td className="num">{price(t.exit)}</td>
              <td className={`num ${tone(t.pnl)}`}>{signedMoney(t.pnl)} ({pct(t.pnlPct * (t.leverage || 1), 1, true)})</td>
              <td className="num" title="Trading fees paid on the buy and the sell">${money(t.fees ?? 0)}</td>
              <td><span className={`chip ${t.reason === 'stop-loss' || t.reason === 'liquidation' ? 'chip--loss' : t.reason === 'take-profit' ? 'chip--gain' : ''}`}>{REASONS[t.reason] || t.reason}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
