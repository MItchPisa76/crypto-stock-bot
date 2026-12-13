import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { dateTime, pct, priceIn, signedIn, tone, REASONS } from '../../../../client/src/format.js'
import { niceTicks, useWidth } from '../../../../client/src/components/Charts.jsx'
import { heldPart, rangeOf, timeLabels, timesOf } from './scale.js'
import { usePluginColors } from '../../../../client/src/usePluginColors.js'
import { COLORS } from './colors.js'

const H = 300
const L = 8
const R = 84
const T = 14
const B = 30
const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')

/**
 * One closed trade over its life, in the Portfolio view in place of the account value chart: the asset's price
 * a little before the open to a little after the close, the held part bold and shaded, the buy and sell prices
 * as dashed lines with a mark each. `trade` = a closed row of client/src/ledger.js; onBack = back to the account chart.
 */
export default function TradeChart({ trade: row, onBack }) {
  const trade = timesOf(row)
  const [ref, w] = useWidth()
  const [data, setData] = useState(null) // { points, timeframe, source, note } or { error }
  useEffect(() => {
    let live = true
    setData(null)
    const q = new URLSearchParams({ id: trade.symbol, from: trade.openedAt, to: trade.closedAt })
    api.get(`/api/trade-history?${q}`)
      .then((d) => live && setData(d))
      .catch((e) => live && setData({ error: e.message, points: [] }))
    return () => { live = false }
  }, [trade.symbol, trade.openedAt, trade.closedAt])

  const points = data?.points || []
  const { from, to, lo, hi } = rangeOf(points, trade)
  const plotW = Math.max(100, w - L - R)
  const x = (t) => L + ((t - from) / (to - from)) * plotW
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
  const yt = niceTicks(lo, hi, 5)
  const buyText = trade.short ? 'Sold short' : 'Bought'
  const sellText = trade.short ? 'Bought back' : 'Sold'
  const gain = (trade.pnl ?? 0) >= 0
  const mark = (t, v, label, below) => (
    <g>
      <circle cx={x(t)} cy={y(v)} r={5} style={{ fill: label === buyText ? 'var(--price)' : gain ? 'var(--gain)' : 'var(--loss)', stroke: 'var(--panel)' }} strokeWidth="2" />
      <text x={x(t)} y={y(v) + (below ? 18 : -10)} textAnchor="middle" style={{ fill: 'var(--ink-2)', fontWeight: 600 }}>{label}</text>
    </g>
  )

  const colors = usePluginColors('trade-history', COLORS)
  return (
    <div className="acct tradechart" style={colors}>
      <div className="acct__head">
        <div>
          <div className="acct__period">{trade.asset}{trade.short ? ', short' : ''}: {dateTime(trade.openedAt)} to {dateTime(trade.closedAt)}</div>
          <div className={`acct__change ${tone(trade.pnl)}`}>
            {signedIn(trade.pnl, trade.symbol, trade.trade?.ccy)} ({pct(trade.pnlPct, 2, true)}){trade.reason ? `, ${(REASONS[trade.reason] || trade.reason).toLowerCase()}` : ''}
          </div>
        </div>
        <button type="button" className="btn btn--small" onClick={onBack}>Back to account value</button>
      </div>
      <div ref={ref} className="chart" role="img"
        aria-label={`${trade.asset} price from before the open to after the close: ${buyText.toLowerCase()} at ${priceIn(trade.entry, trade.symbol)}, ${sellText.toLowerCase()} at ${priceIn(trade.exit, trade.symbol)}.`}>
        {!data ? (
          <div className="chart__empty" style={{ height: H }}>Loading the prices of this trade.</div>
        ) : (
          <svg width={w} height={H}>
            {yt.map((v) => <line key={v} x1={L} x2={L + plotW} y1={y(v)} y2={y(v)} style={{ stroke: 'var(--grid)' }} />)}
            <rect x={x(trade.openedAt)} y={T} width={Math.max(1, x(trade.closedAt) - x(trade.openedAt))} height={H - T - B} style={{ fill: gain ? 'var(--gain)' : 'var(--loss)' }} opacity="0.08" />
            <line x1={L} x2={L + plotW} y1={y(trade.entry)} y2={y(trade.entry)} style={{ stroke: 'var(--price)' }} strokeDasharray="4 4" />
            <line x1={L} x2={L + plotW} y1={y(trade.exit)} y2={y(trade.exit)} style={{ stroke: gain ? 'var(--gain)' : 'var(--loss)' }} strokeDasharray="4 4" />
            {points.length > 1 && <path d={path(points.map((p) => [x(p.t), y(p.price)]))} fill="none" style={{ stroke: 'var(--ink-3)' }} strokeWidth="1.5" />}
            <path d={path(heldPart(points, trade).map((p) => [x(p.t), y(p.price)]))} fill="none" style={{ stroke: 'var(--price)' }} strokeWidth="2.5" strokeLinejoin="round" />
            {mark(trade.openedAt, trade.entry, buyText, trade.exit > trade.entry)}
            {mark(trade.closedAt, trade.exit, sellText, trade.exit < trade.entry)}
            {yt.map((v) => <text key={v} x={L + plotW + 8} y={y(v) + 4}>{priceIn(v, trade.symbol)}</text>)}
            {timeLabels(from, to).map((l) => <text key={l.t} x={x(l.t)} y={H - 10} textAnchor="middle">{l.label}</text>)}
          </svg>
        )}
      </div>
      <p className="group__hint acct__hint">
        {data?.error ? `Could not load the prices: ${data.error}` : data?.note || (data ? `${data.timeframe} candles${data.source === 'exchange' ? ' from the exchange' : ''}. The bold part is the time the position was open.` : '')}
      </p>
    </div>
  )
}
