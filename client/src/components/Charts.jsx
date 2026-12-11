import { useEffect, useMemo, useRef, useState } from 'react'
import { price as fmtPrice, clock, dateTime, money, day } from '../format.js'
import { activeStop, stopMoves, stopSteps, stopKindName } from '../stops.js'

export function niceTicks(min, max, count = 5) {
  const span = max - min || 1
  const raw = span / count
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || mag * 10
  const out = []
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(v)
  out.step = step
  return out
}

const axisFmt = (ticks) => {
  const dec = ticks.step >= 1 ? 0 : Math.min(6, Math.ceil(-Math.log10(ticks.step)))
  return (v) => Number(v).toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec })
}

export function useWidth() {
  const ref = useRef(null)
  const [w, setW] = useState(760)
  useEffect(() => {
    if (!ref.current) return undefined
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.floor(e.contentRect.width))))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')

function seriesPath(data, key, x, y) {
  let d = ''
  let pen = false
  data.forEach((row, i) => {
    const v = row[key]
    if (v === null || v === undefined) { pen = false; return }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `
    pen = true
  })
  return d
}

/**
 * The strip chart: price with its two averages on graph paper, trade markers, the open position's
 * stop and target, and an RSI strip underneath. Hover (or touch) to read any candle.
 */
/** The moving stop as a step path: flat until a new high raises it, then a vertical step up. */
function stepPath(values, x, y) {
  let d = ''
  values.forEach((v, i) => {
    if (v === null) return
    d += d ? ` H${x(i)} V${y(v)}` : `M${x(i)} ${y(v)}`
  })
  return d
}

/** stopLine: draw the stop the bot really uses as a rising line (stop-display plugin). */
export function PriceChart({ data, position, markers, symbolKey, fastLabel, slowLabel, stopLine = false }) {
  const [ref, w] = useWidth()
  const [hover, setHover] = useState(null)
  const H = 330
  const RSI_H = 84
  const GAP = 20
  const L = 8
  const R = 78
  const T = 14
  const B = 26
  const plotW = w - L - R
  const plotH = H - T - B
  const n = data.length

  // the moving stop (trailing or raised), when asked for and the position has one
  const steps = useMemo(() => (stopLine && position && stopMoves(position) ? stopSteps(data, position) : null), [stopLine, position, data])
  const nowStop = steps ? activeStop(position) : null

  const calc = useMemo(() => {
    if (n < 2) return null
    const vals = []
    data.forEach((d) => {
      vals.push(d.price)
      if (d.smaFast != null) vals.push(d.smaFast)
      if (d.smaSlow != null) vals.push(d.smaSlow)
    })
    if (position) {
      vals.push(position.entry)
      if (position.stop) vals.push(position.stop)
      if (position.takeProfit) vals.push(position.takeProfit)
      if (steps) for (const v of steps) if (v !== null) vals.push(v)
    }
    let min = Math.min(...vals)
    let max = Math.max(...vals)
    const pad = (max - min || max * 0.01) * 0.08
    min -= pad
    max += pad
    return { min, max }
  }, [data, position, n, steps])

  if (!calc) return <div className="chart__empty">Waiting for the first candles to arrive.</div>

  const x = (i) => L + (i * plotW) / (n - 1)
  const y = (v) => T + (1 - (v - calc.min) / (calc.max - calc.min)) * plotH
  const yr = (v) => H + GAP + (1 - v / 100) * (RSI_H - 8) + 4
  const ticks = niceTicks(calc.min, calc.max, 5)
  const fmtTick = axisFmt(ticks)
  const span = data[n - 1].time - data[0].time
  const label = (t) => (span > 36 * 3600e3 ? dateTime(t) : clock(t))
  const xTicks = (w < 520 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map((f) => Math.round(f * (n - 1)))

  const idxOf = (time) => {
    let best = -1
    let bd = Infinity
    data.forEach((d, i) => { const dd = Math.abs(d.time - time); if (dd < bd) { bd = dd; best = i } })
    return bd <= Math.max(span / n, 1) * 1.5 ? best : -1
  }

  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - rect.left - L) / plotW) * (n - 1))
    setHover(Math.min(n - 1, Math.max(0, i)))
  }
  const h = hover !== null ? data[hover] : null

  return (
    <div className="chart" ref={ref}>
      <svg
        width={w}
        height={H + GAP + RSI_H + 6}
        role="img"
        aria-label={`Price chart for ${symbolKey} with moving averages and RSI`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <pattern id="g-minor" width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M16 0H0V16" fill="none" style={{ stroke: 'var(--grid)' }} strokeWidth="1" />
          </pattern>
          <pattern id="g-major" width="80" height="80" patternUnits="userSpaceOnUse">
            <path d="M80 0H0V80" fill="none" style={{ stroke: 'var(--grid-major)' }} strokeWidth="1" />
          </pattern>
        </defs>

        <rect x={L} y={T} width={plotW} height={plotH} fill="url(#g-minor)" />
        <rect x={L} y={T} width={plotW} height={plotH} fill="url(#g-major)" />
        <rect x={L} y={H + GAP} width={plotW} height={RSI_H} fill="url(#g-minor)" />

        {ticks.map((t) => (
          <text key={t} x={w - R + 8} y={y(t) + 4}>{fmtTick(t)}</text>
        ))}
        {xTicks.map((i, k) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={k === 0 ? 'start' : k === xTicks.length - 1 ? 'end' : 'middle'}>
            {label(data[i].time)}
          </text>
        ))}

        <g key={symbolKey}>
          <path className="trace" pathLength="1" d={seriesPath(data, 'smaSlow', x, y)} style={{ stroke: 'var(--slow)' }} strokeWidth="1.6" />
          <path className="trace" pathLength="1" d={seriesPath(data, 'smaFast', x, y)} style={{ stroke: 'var(--fast)' }} strokeWidth="1.6" />
          <path className="trace" pathLength="1" d={seriesPath(data, 'price', x, y)} style={{ stroke: 'var(--price)' }} strokeWidth="2.2" />
        </g>

        {position && (
          <g>
            {[
              [position.entry, 'In', 'var(--ink-2)', ''],
              [position.stop, steps ? 'First stop' : 'Stop', 'var(--loss)', steps ? '2 5' : '5 4'],
              [position.takeProfit, 'Target', 'var(--gain)', '5 4'],
            ].filter(([v]) => v).map(([v, name, color, dash]) => (
              <g key={name}>
                <line x1={L} x2={w - R} y1={y(v)} y2={y(v)} style={{ stroke: color }} strokeWidth="1.3" strokeDasharray={dash} />
                <text x={L + 8} y={y(v) - 5} style={{ fill: color, fontWeight: 600, stroke: 'var(--panel)', strokeWidth: 4, paintOrder: 'stroke' }}>{name} {fmtPrice(v)}</text>
              </g>
            ))}
          </g>
        )}

        {steps && nowStop && (
          <g>
            <path d={stepPath(steps, x, y)} style={{ stroke: 'var(--loss)', fill: 'none' }} strokeWidth="2" />
            <text x={w - R - 8} y={y(nowStop.price) - 5} textAnchor="end" style={{ fill: 'var(--loss)', fontWeight: 600, stroke: 'var(--panel)', strokeWidth: 4, paintOrder: 'stroke' }}>
              {stopKindName(nowStop.kind, position.short)} {fmtPrice(nowStop.price)}
            </text>
          </g>
        )}

        {markers.map((m, k) => {
          const i = idxOf(m.time)
          if (i < 0) return null
          const cx = x(i)
          const cy = y(m.price)
          const entry = m.side === 'buy' // trades keep side 'buy' = entry, 'sell' = exit; a short sells first
          const up = entry !== !!m.short // the triangle points up for a purchase (a long's buy, a short's buy-back)
          const color = entry ? 'var(--gain)' : m.pnl >= 0 ? 'var(--gain)' : 'var(--loss)'
          const d = up ? `M${cx} ${cy - 3} l7 12 h-14 z` : `M${cx} ${cy + 3} l7 -12 h-14 z`
          const what = m.short ? (entry ? 'Sold short' : 'Bought back') : entry ? 'Bought' : 'Sold'
          return <path key={k} d={d} style={{ fill: color, stroke: 'var(--panel)' }} strokeWidth="1.5"><title>{what} at {fmtPrice(m.price)}</title></path>
        })}

        {/* RSI strip */}
        <line x1={L} x2={w - R} y1={yr(70)} y2={yr(70)} style={{ stroke: 'var(--loss)' }} strokeDasharray="3 4" opacity="0.6" />
        <line x1={L} x2={w - R} y1={yr(30)} y2={yr(30)} style={{ stroke: 'var(--gain)' }} strokeDasharray="3 4" opacity="0.6" />
        <path d={seriesPath(data, 'rsi', x, yr)} fill="none" style={{ stroke: 'var(--ink-2)' }} strokeWidth="1.6" />
        <text x={w - R + 8} y={yr(70) + 4}>70</text>
        <text x={w - R + 8} y={yr(30) + 4}>30</text>
        <text x={L + 4} y={H + GAP + 13}>RSI {h?.rsi != null ? h.rsi.toFixed(0) : data[n - 1].rsi != null ? data[n - 1].rsi.toFixed(0) : ''}</text>

        {h && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={H + GAP + RSI_H} style={{ stroke: 'var(--ink-3)' }} strokeDasharray="2 3" />
            <circle cx={x(hover)} cy={y(h.price)} r="4" style={{ fill: 'var(--price)', stroke: 'var(--panel)' }} strokeWidth="2" />
            {(() => {
              const bx = Math.min(Math.max(x(hover) + 12, L), w - R - 168)
              return (
                <g transform={`translate(${bx} ${T + 6})`}>
                  <rect width="160" height="78" rx="8" style={{ fill: 'var(--panel)', stroke: 'var(--rule)' }} />
                  <text x="10" y="18" style={{ fill: 'var(--ink-2)' }}>{dateTime(h.time)}</text>
                  <text x="10" y="36" style={{ fill: 'var(--ink)', fontWeight: 700, fontSize: 13 }}>Price {fmtPrice(h.price)}</text>
                  <text x="10" y="54" style={{ fill: 'var(--fast)' }}>Fast {h.smaFast != null ? fmtPrice(h.smaFast) : '–'}</text>
                  <text x="10" y="70" style={{ fill: 'var(--slow)' }}>Slow {h.smaSlow != null ? fmtPrice(h.smaSlow) : '–'}</text>
                </g>
              )
            })()}
          </g>
        )}
      </svg>
    </div>
  )
}

export function Sparkline({ values, label }) {
  const [ref, w] = useWidth()
  if (!values || values.length < 2) return <div ref={ref} className="spark" />
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => [(i * (w - 4)) / (values.length - 1) + 2, 40 - ((v - min) / span) * 36])
  const up = values[values.length - 1] >= values[0]
  return (
    <div ref={ref}>
      <svg className="spark" width={w} height="44" role="img" aria-label={label}>
        <path d={`${path(pts)} L${w - 2} 44 L2 44 Z`} style={{ fill: up ? 'var(--gain-bg)' : 'var(--loss-bg)' }} />
        <path d={path(pts)} fill="none" style={{ stroke: up ? 'var(--gain)' : 'var(--loss)' }} strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </div>
  )
}

/** Equity over time with drawdown shaded underneath (used for backtest results). */
export function EquityCurve({ points, startingEquity }) {
  const [ref, w] = useWidth()
  const H = 220
  const L = 8
  const R = 78
  const T = 12
  const B = 24
  const pts = useMemo(() => {
    if (!points || points.length < 2) return []
    const step = Math.ceil(points.length / 700)
    return points.filter((_, i) => i % step === 0 || i === points.length - 1)
  }, [points])
  if (pts.length < 2) return null

  const eq = pts.map((p) => p.equity)
  let min = Math.min(...eq, startingEquity)
  let max = Math.max(...eq, startingEquity)
  const pad = (max - min || 1) * 0.08
  min -= pad
  max += pad
  const plotW = w - L - R
  const x = (i) => L + (i * plotW) / (pts.length - 1)
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B)
  let peak = -Infinity
  const peaks = eq.map((v) => (peak = Math.max(peak, v)))
  const top = peaks.map((p, i) => [x(i), y(p)])
  const bottom = eq.map((v, i) => [x(i), y(v)]).reverse()
  const ddPath = `${path(top)} ${path(bottom).replace('M', 'L')} Z`
  const ticks = niceTicks(min, max, 4)

  return (
    <div className="chart" ref={ref}>
      <svg width={w} height={H} role="img" aria-label="Equity curve of the backtest">
        <defs>
          <pattern id="g-minor-eq" width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M16 0H0V16" fill="none" style={{ stroke: 'var(--grid)' }} strokeWidth="1" />
          </pattern>
        </defs>
        <rect x={L} y={T} width={plotW} height={H - T - B} fill="url(#g-minor-eq)" />
        <path d={ddPath} style={{ fill: 'var(--loss-bg)' }} opacity="0.8" />
        <line x1={L} x2={w - R} y1={y(startingEquity)} y2={y(startingEquity)} style={{ stroke: 'var(--ink-3)' }} strokeDasharray="4 4" />
        <path d={path(eq.map((v, i) => [x(i), y(v)]))} fill="none" style={{ stroke: 'var(--price)' }} strokeWidth="2" strokeLinejoin="round" />
        {ticks.map((t) => <text key={t} x={w - R + 8} y={y(t) + 4}>{money(t, 0)}</text>)}
        <text x={L} y={H - 6}>{day(pts[0].t)}</text>
        <text x={w - R} y={H - 6} textAnchor="end">{day(pts[pts.length - 1].t)}</text>
      </svg>
    </div>
  )
}
