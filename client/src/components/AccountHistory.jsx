import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.js'
import { money, pct, signedIn, signedUsd, tone, usd } from '../format.js'
import { tradeKey } from '../ledger.js'
import { niceTicks, useWidth } from './Charts.jsx'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const RANGES = [
  { label: '1h', span: HOUR },
  { label: '1d', span: DAY },
  { label: '1w', span: 7 * DAY },
  { label: '1m', span: 30 * DAY },
  { label: 'All', span: null },
]
const MIN_SPAN = 10 * MIN
const TIME_STEPS = [MIN, 5 * MIN, 15 * MIN, 30 * MIN, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 91 * DAY, 182 * DAY, 365 * DAY]
const H = 300
const L = 8
const R = 84
const T = 14
const B = 30

const fmtTime = (t, opts) => new Date(t).toLocaleString([], opts)
const stamp = (t) => fmtTime(t, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Time-axis ticks on local clock boundaries (midnight, whole hours...). */
function timeTicks(from, to, width) {
  const span = to - from
  const step = TIME_STEPS.find((s) => span / s <= width / 110) || TIME_STEPS[TIME_STEPS.length - 1]
  const tz = new Date(from).getTimezoneOffset() * MIN
  const out = []
  for (let t = Math.ceil((from - tz) / step) * step + tz; t <= to; t += step) {
    const d = new Date(t)
    const midnight = d.getHours() === 0 && d.getMinutes() === 0
    const label = step >= 30 * DAY ? fmtTime(t, { month: 'short', year: 'numeric' })
      : step >= DAY || midnight ? fmtTime(t, { month: 'short', day: 'numeric' })
        : fmtTime(t, { hour: '2-digit', minute: '2-digit' })
    out.push({ t, label, strong: midnight && step < DAY })
  }
  return out
}

/** Index of the last point at or before t (binary search). */
function indexAt(points, t) {
  let lo = 0
  let hi = points.length - 1
  if (hi < 0 || t < points[0].t) return -1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (points[mid].t <= t) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * Scrollable account-value chart: drag (or swipe) to go back in time, wheel or pinch to zoom,
 * arrow keys and +/- on the keyboard. Follows the latest value until you scroll away.
 */
/**
 * Linked with the table under it (Portfolio view): `highlight` = the key of a trade to ring (a row is pointed at),
 * `focus` = { key, time } of a trade picked in the table (the view moves to it), `onTradeHover(key | null)` and
 * `onTradePick(key)` when a dot is pointed at or clicked. Keys from ledger.js tradeKey.
 */
export default function AccountHistory({ status, trades = [], highlight = null, focus = null, onTradeHover, onTradePick }) {
  const [ref, w] = useWidth()
  const box = useRef(null)
  const [view, setView] = useState({ span: DAY, end: null }) // end null = follow now
  const [data, setData] = useState({ points: [], first: null, last: null })
  const [hover, setHover] = useState(null)
  const drag = useRef(null)
  const pointers = useRef(new Map())
  const hoverKey = useRef(null)

  const bounds = status.historyBounds || {}
  const latest = Math.max(bounds.last || 0, Date.now() - (Date.now() % MIN))
  const first = bounds.first ?? latest
  const nowEnd = latest + MIN
  const total = Math.max(MIN_SPAN, nowEnd - first)
  const span = view.span === null ? total * 1.02 : Math.min(view.span, Math.max(total * 1.5, DAY))
  const end = view.end === null ? nowEnd : view.end
  const from = end - span
  const plotW = Math.max(100, w - L - R)

  // a trade picked in the table: put it in the middle of the view (unless it is already in sight)
  useEffect(() => {
    if (!focus?.time) return
    setView((v) => {
      const s = v.span === null ? total * 1.02 : v.span
      const e = v.end === null ? nowEnd : v.end
      if (focus.time > e - s * 0.95 && focus.time < e - s * 0.05) return v
      return { span: s, end: Math.min(nowEnd, focus.time + s / 2) }
    })
  }, [focus]) // eslint-disable-line react-hooks/exhaustive-deps

  // fetch the visible window plus half a window on each side, so short drags need no new request
  useEffect(() => {
    const ctrl = new AbortController()
    const id = setTimeout(async () => {
      try {
        const q = `from=${Math.floor(from - span / 2)}&to=${Math.ceil(end + span / 2)}&points=${Math.round(plotW * 2)}`
        const res = await fetch(`/api/equity?${q}`, { signal: ctrl.signal })
        if (res.ok) setData(await res.json())
      } catch { /* aborted or offline: keep what we have */ }
    }, 120)
    return () => { clearTimeout(id); ctrl.abort() }
    // refetch when the window moves noticeably, or when a new minute is recorded while following
  }, [Math.round(from / (span / 50)), Math.round(span), Math.round(plotW / 50), view.end === null ? bounds.last : 0]) // eslint-disable-line react-hooks/exhaustive-deps

  // the newest value arrives with every status update; show it right away when following
  const points = useMemo(() => {
    const p = data.points || []
    if (view.end !== null || !status.running || !Number.isFinite(status.equity) || !p.length) return p
    const t = Date.now()
    if (t <= p[p.length - 1].t) return p
    return [...p, { t, v: status.equity, lo: status.equity, hi: status.equity }]
  }, [data, status.equity, status.running, view.end])

  const clampEnd = useCallback((e, s) => {
    if (e >= nowEnd - s * 0.01) return null // back at the live edge: follow again
    return Math.max(first + s * 0.1, e)
  }, [nowEnd, first])

  const pan = useCallback((dt) => setView((v) => {
    const s = v.span === null ? total * 1.02 : v.span
    const e = (v.end === null ? nowEnd : v.end) + dt
    return { span: s, end: clampEnd(e, s) }
  }), [total, nowEnd, clampEnd])

  /** Zoom by `factor` keeping the time under `fx` (0..1 across the plot) in place. */
  const zoom = useCallback((factor, fx = 1) => setView(() => {
    const s = Math.min(Math.max(MIN_SPAN, span * factor), Math.max(total * 1.5, DAY))
    const tAt = from + fx * span
    const e = tAt + (1 - fx) * s
    return { span: s, end: clampEnd(e, s) }
  }), [span, from, total, clampEnd])

  // wheel: vertical zooms, horizontal (or shift) scrolls; needs a non-passive listener to keep the page still
  useEffect(() => {
    const el = box.current
    if (!el) return undefined
    const onWheel = (e) => {
      const rect = el.getBoundingClientRect()
      const fx = Math.min(1, Math.max(0, (e.clientX - rect.left - L) / plotW))
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault()
        pan(((e.deltaX || e.deltaY) / plotW) * span)
      } else if (e.deltaY) {
        e.preventDefault()
        zoom(Math.pow(1.0015, e.deltaY), fx)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [pan, zoom, plotW, span])

  const vis = useMemo(() => points.filter((p) => p.t >= from && p.t <= end), [points, from, end])
  const inView = vis.length ? vis : points.slice(Math.max(0, indexAt(points, from)), Math.max(0, indexAt(points, from)) + 1)
  let lo = Math.min(...inView.map((p) => p.lo))
  let hi = Math.max(...inView.map((p) => p.hi))
  if (!Number.isFinite(lo)) { lo = status.equity || 0; hi = lo }
  const padY = (hi - lo || Math.abs(hi) * 0.002 || 1) * 0.12
  lo -= padY
  hi += padY
  const x = (t) => L + ((t - from) / span) * plotW
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
  const tFromX = (px) => from + ((px - L) / plotW) * span

  // the line breaks across gaps (bot off); a dashed link shows the jump
  const { line, band, links } = useMemo(() => {
    let d = ''
    const up = []
    const down = []
    const lk = []
    const gap = Math.max(10 * MIN, (span / plotW) * 6)
    points.forEach((p, i) => {
      const prev = points[i - 1]
      const broken = prev && p.t - prev.t > gap
      if (broken) lk.push([prev, p])
      d += `${!prev || broken ? 'M' : 'L'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)} `
      up.push(`${x(p.t).toFixed(1)} ${y(p.hi).toFixed(1)}`)
      down.unshift(`${x(p.t).toFixed(1)} ${y(p.lo).toFixed(1)}`)
    })
    return { line: d, band: up.length ? `M${up.join(' L')} L${down.join(' L')} Z` : '', links: lk }
  }, [points, from, span, lo, hi, plotW]) // eslint-disable-line react-hooks/exhaustive-deps

  // paper trades carry the clock time they happened (`at`); their `time` is the candle's, which can be up to a candle earlier
  const sells = useMemo(() => trades
    .filter((t) => t.side === 'sell' && !t.live)
    .map((t) => ({ ...t, time: t.at ?? t.time }))
    .filter((t) => t.time >= from && t.time <= end), [trades, from, end])
  const valueAt = (t) => { const i = indexAt(points, t); return i < 0 ? null : points[i].v }

  const startV = valueAt(from) ?? vis[0]?.v
  const endV = vis.length ? vis[vis.length - 1].v : startV
  const change = startV != null && endV != null ? endV - startV : null
  const xt = timeTicks(from, end, plotW)
  const yt = niceTicks(lo, hi, 4)

  const onPointerDown = (e) => {
    pointers.current.set(e.pointerId, e.clientX)
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (pointers.current.size === 1) drag.current = { x: e.clientX, end, span, moved: false }
    else drag.current = { pinch: Math.abs([...pointers.current.values()].reduce((a, b) => a - b)), span, end }
  }
  const onPointerMove = (e) => {
    const rect = box.current.getBoundingClientRect()
    const px = e.clientX - rect.left
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, e.clientX)
    const d = drag.current
    if (d && pointers.current.size >= 2 && d.pinch) {
      const dist = Math.abs([...pointers.current.values()].reduce((a, b) => a - b)) || 1
      const s = Math.min(Math.max(MIN_SPAN, d.span * (d.pinch / dist)), Math.max(total * 1.5, DAY))
      setView({ span: s, end: clampEnd(d.end, s) })
      return
    }
    if (d && pointers.current.size === 1) {
      const dx = e.clientX - d.x
      if (Math.abs(dx) > 3) d.moved = true
      if (d.moved) {
        setHover(null)
        setView({ span: d.span, end: clampEnd(d.end - (dx / plotW) * d.span, d.span) })
        return
      }
    }
    // a trade dot first: one closed after the last minute point sits just past the plot's right edge
    const near = sells.find((s) => Math.abs(x(s.time) - px) < 6)
    const key = near ? tradeKey(near.symbol, near.time) : null
    if (key !== hoverKey.current) { hoverKey.current = key; onTradeHover?.(key) }
    if ((!near && (px < L || px > L + plotW)) || !points.length) { setHover(null); return }
    const i = indexAt(points, tFromX(Math.min(px, L + plotW)))
    const p = points[Math.max(0, i)]
    setHover({ p, trade: near || null })
  }
  const onPointerUp = (e) => {
    // a click (no drag) on a dot picks that trade in the table
    if (drag.current && !drag.current.moved && !drag.current.pinch && hover?.trade) onTradePick?.(tradeKey(hover.trade.symbol, hover.trade.time))
    pointers.current.delete(e.pointerId)
    if (pointers.current.size === 0) drag.current = null
  }

  const onKey = (e) => {
    const k = e.key
    if (k === 'ArrowLeft') pan(-span * 0.15)
    else if (k === 'ArrowRight') pan(span * 0.15)
    else if (k === '+' || k === '=') zoom(0.7, 0.5)
    else if (k === '-' || k === '_') zoom(1 / 0.7, 0.5)
    else if (k === 'End') setView((v) => ({ ...v, end: null }))
    else if (k === 'Home') setView({ span, end: first + span * 0.98 })
    else return
    e.preventDefault()
  }

  const activeRange = RANGES.find((r) => (r.span === null ? view.span === null : view.span === r.span))
  const following = view.end === null

  if (!bounds.count || bounds.count < 2) {
    return (
      <div className="acct">
        <p className="group__hint">The chart fills in while the bot runs: one point per minute for the last week, one per hour for up to two years. Come back in a few minutes.</p>
      </div>
    )
  }

  const hp = hover?.p
  return (
    <div className="acct">
      <div className="acct__head">
        <div>
          <div className="acct__period">{stamp(Math.max(from, first))} to {following ? 'now' : stamp(end)}</div>
          {change !== null && (
            <div className={`acct__change ${tone(change)}`}>
              {signedUsd(change)} ({pct(startV ? (change / startV) * 100 : 0, 2, true)}) in this period
            </div>
          )}
        </div>
        <div className="acct__tools">
          <div className="seg seg--small" role="radiogroup" aria-label="Time range">
            {RANGES.map((r) => (
              <button key={r.label} type="button" role="radio" aria-checked={activeRange === r} onClick={() => setView({ span: r.span, end: null })}>{r.label}</button>
            ))}
          </div>
          <button type="button" className="btn btn--small iconbtn" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoom(0.6, following ? 1 : 0.5)}>+</button>
          <button type="button" className="btn btn--small iconbtn" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoom(1 / 0.6, following ? 1 : 0.5)}>−</button>
          {!following && <button type="button" className="btn btn--small btn--solid" onClick={() => setView((v) => ({ ...v, end: null }))}>Back to now</button>}
        </div>
      </div>

      <div
        ref={(el) => { box.current = el; ref.current = el }}
        className="chart acct__chart" tabIndex={0} role="img"
        aria-label={`Account value from ${stamp(Math.max(from, first))} to ${following ? 'now' : stamp(end)}. Use the arrow keys to scroll and plus or minus to zoom.`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onPointerLeave={(e) => { if (!pointers.current.size) setHover(null); if (hoverKey.current) { hoverKey.current = null; onTradeHover?.(null) } onPointerUp(e) }}
        onKeyDown={onKey}
        style={{ cursor: drag.current?.moved ? 'grabbing' : 'grab' }}
      >
        <svg width={w} height={H}>
          <defs>
            <clipPath id="acct-clip"><rect x={L} y={0} width={plotW} height={H} /></clipPath>
            <pattern id="g-minor-acct" width="16" height="16" patternUnits="userSpaceOnUse">
              <path d="M16 0H0V16" fill="none" style={{ stroke: 'var(--grid)' }} strokeWidth="1" />
            </pattern>
          </defs>
          <rect x={L} y={T} width={plotW} height={H - T - B} fill="url(#g-minor-acct)" />
          {xt.map((t) => (
            <line key={t.t} x1={x(t.t)} x2={x(t.t)} y1={T} y2={H - B} style={{ stroke: 'var(--grid)' }} strokeWidth={t.strong ? 2 : 1} />
          ))}
          <g clipPath="url(#acct-clip)">
            {status.startingEquity > lo && status.startingEquity < hi && (
              <line x1={L} x2={L + plotW} y1={y(status.startingEquity)} y2={y(status.startingEquity)} style={{ stroke: 'var(--ink-3)' }} strokeDasharray="4 4" />
            )}
            {first > from && <rect x={L} y={T} width={Math.max(0, x(first) - L)} height={H - T - B} style={{ fill: 'var(--panel-2)' }} opacity="0.7" />}
            <path d={band} style={{ fill: 'var(--price)' }} opacity="0.12" />
            {links.map(([a, b], k) => (
              <line key={k} x1={x(a.t)} y1={y(a.v)} x2={x(b.t)} y2={y(b.v)} style={{ stroke: 'var(--ink-3)' }} strokeDasharray="3 4" />
            ))}
            <path d={line} fill="none" style={{ stroke: 'var(--price)' }} strokeWidth="2" strokeLinejoin="round" />
            {sells.map((s, k) => {
              const v = valueAt(s.time)
              if (v === null) return null
              const on = highlight === tradeKey(s.symbol, s.time)
              return <circle key={k} cx={x(s.time)} cy={y(v)} r={on ? 7 : 4} className={on ? 'acct__dot--on' : undefined} style={{ fill: s.pnl >= 0 ? 'var(--gain)' : 'var(--loss)', stroke: on ? 'var(--ink)' : 'var(--panel)' }} strokeWidth={on ? 2.5 : 1.5} />
            })}
          </g>
          {yt.map((t) => <text key={t} x={L + plotW + 8} y={y(t) + 4}>{money(t, yt.step >= 1 ? 0 : 2)}</text>)}
          {xt.map((t) => (x(t.t) > L + 20 && x(t.t) < L + plotW - 20) && (
            <text key={t.t} x={x(t.t)} y={H - 10} textAnchor="middle" style={t.strong ? { fill: 'var(--ink-2)', fontWeight: 600 } : undefined}>{t.label}</text>
          ))}
          {status.startingEquity > lo && status.startingEquity < hi && (
            <text x={L + 6} y={y(status.startingEquity) - 6} style={{ fill: 'var(--ink-3)' }}>Start {usd(status.startingEquity, 0)}</text>
          )}

          {hp && (
            <g pointerEvents="none">
              <line x1={x(hp.t)} x2={x(hp.t)} y1={T} y2={H - B} style={{ stroke: 'var(--ink-3)' }} strokeDasharray="2 3" />
              <circle cx={x(hp.t)} cy={y(hp.v)} r="4" style={{ fill: 'var(--price)', stroke: 'var(--panel)' }} strokeWidth="2" />
              {(() => {
                const rows = [
                  [stamp(hp.t), 'var(--ink-2)', 400],
                  [usd(hp.v), 'var(--ink)', 700],
                  startV ? [`${pct(((hp.v - startV) / startV) * 100, 2, true)} since ${following && view.span === null ? 'the start' : 'the left edge'}`, hp.v >= startV ? 'var(--gain)' : 'var(--loss)', 400] : null,
                  hp.hi - hp.lo > Math.abs(hp.v) * 1e-6 ? [`Low ${usd(hp.lo)}, high ${usd(hp.hi)}`, 'var(--ink-2)', 400] : null,
                  hover.trade ? [`Sold ${hover.trade.symbol.split(':').slice(1).join(':')}: ${signedIn(hover.trade.pnl, hover.trade.symbol, hover.trade.ccy)}`, hover.trade.pnl >= 0 ? 'var(--gain)' : 'var(--loss)', 600] : null,
                ].filter(Boolean)
                const bw = 210
                const bx = Math.min(Math.max(x(hp.t) + 12, L), L + plotW - bw - 4)
                return (
                  <g transform={`translate(${bx} ${T + 6})`}>
                    <rect width={bw} height={14 + rows.length * 18} rx="8" style={{ fill: 'var(--panel)', stroke: 'var(--rule)' }} />
                    {rows.map(([txt, color, weight], k) => (
                      <text key={k} x="10" y={20 + k * 18} style={{ fill: color, fontWeight: weight, fontSize: k === 1 ? 14 : 12 }}>{txt}</text>
                    ))}
                  </g>
                )
              })()}
            </g>
          )}
        </svg>
      </div>
      <p className="group__hint acct__hint">
        Drag or swipe to scroll back in time, use the mouse wheel or pinch to zoom, or the arrow and plus/minus keys.
        Dots are closed trades: point at one to find it in the table, click it to pick it. The band shows the low and high inside each point; dashed lines cross times the bot was off.
      </p>
    </div>
  )
}
