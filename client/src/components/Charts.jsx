import { useEffect, useMemo, useRef, useState } from 'react'
import { money, day } from '../format.js'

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
