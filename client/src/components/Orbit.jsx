import { useEffect, useRef, useState } from 'react'
import { RINGS, point, radiusFor, zoneOf } from '../orbit.js'
import { pct, priceIn, splitId } from '../format.js'

// One turn every 90 seconds, the same for every position.
const TURN_MS = 90_000
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function useClock(running) {
  const [t, setT] = useState(0)
  const start = useRef(performance.now() - 0)
  const offset = useRef(0)
  useEffect(() => {
    if (!running) return
    start.current = performance.now() - offset.current
    let id
    const tick = (now) => { offset.current = now - start.current; setT(offset.current); id = requestAnimationFrame(tick) }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [running])
  return t
}

/** Radii glide to their new value instead of jumping when the price moves. */
function useSmooth(targets, t) {
  const cur = useRef({})
  const last = useRef(t)
  const dt = Math.min(1000, Math.max(0, t - last.current))
  last.current = t
  const k = dt ? 1 - Math.exp(-dt / 350) : 1
  const out = {}
  for (const [id, r] of Object.entries(targets)) {
    const prev = cur.current[id]
    out[id] = prev === undefined ? r : prev + (r - prev) * k
  }
  cur.current = out
  return out
}

export default function OrbitView({ positions = [], symbols = [], selected, onSelect }) {
  const [paused, setPaused] = useState(reducedMotion)
  const t = useClock(!paused)
  const last = Object.fromEntries(symbols.map((s) => [s.symbol, s.lastPrice]))
  const open = [...positions].sort((a, b) => (a.openedAt ?? 0) - (b.openedAt ?? 0))
  const targets = Object.fromEntries(open.map((p) => [p.symbol, radiusFor(p, last[p.symbol])]))
  const radii = useSmooth(targets, t)
  const openIds = new Set(open.map((p) => p.symbol))
  const idle = symbols.filter((s) => !openIds.has(s.symbol))
  const shownIdle = idle.slice(0, 12)
  const spin = t / TURN_MS

  return (
    <div className="orbit">
      <div className="orbit__bar">
        <p className="group__hint" style={{ margin: 0 }}>
          Open positions circle the center. The closer to the outer green ring, the closer to the take-profit; the closer to the inner red ring, the closer to the stop-loss. The middle ring is the buy price. Every position uses the same rings, whatever its prices.
        </p>
        <button className="btn btn--small" onClick={() => setPaused(!paused)} aria-pressed={paused}>{paused ? 'Play' : 'Pause'}</button>
      </div>
      <svg viewBox="0 0 600 600" className="orbit__svg" role="img" aria-label={`Orbit view: ${open.length} open ${open.length === 1 ? 'position' : 'positions'}, ${idle.length} other ${idle.length === 1 ? 'asset' : 'assets'}`}>
        <circle cx="300" cy="300" r={RINGS.target} className="orbit__ring orbit__ring--target" />
        <circle cx="300" cy="300" r={RINGS.buy} className="orbit__ring orbit__ring--buy" />
        <circle cx="300" cy="300" r={RINGS.stop} className="orbit__ring orbit__ring--stop" />
        <text x="300" y={300 - RINGS.target - 6} className="orbit__ringlabel orbit__ringlabel--target">Take-profit</text>
        <text x="300" y={300 - RINGS.buy - 6} className="orbit__ringlabel">Buy price</text>
        <text x="300" y={300 - RINGS.stop - 6} className="orbit__ringlabel orbit__ringlabel--stop">Stop-loss</text>

        <circle cx="300" cy="300" r={RINGS.core - 14} className="orbit__core" />
        <text x="300" y="297" className="orbit__corelabel">{open.length} open</text>
        <text x="300" y="312" className="orbit__corelabel orbit__corelabel--small">{idle.length} watching</text>
        {shownIdle.map((s, i) => {
          const q = point(RINGS.core + 8, i / Math.max(shownIdle.length, 1) + 0.04)
          const name = splitId(s.symbol).symbol
          return (
            <g key={s.symbol} className="orbit__idle" onClick={() => onSelect?.(s.symbol)} style={{ cursor: 'pointer' }}>
              <title>{`${splitId(s.symbol).symbol}: no position, price ${priceIn(s.lastPrice, s.symbol)}`}</title>
              <circle cx={q.x} cy={q.y} r={s.symbol === selected ? 4.5 : 3} />
              <text x={q.x} y={q.y + (q.y >= 300 ? 13 : -7)}>{name.slice(0, 9)}</text>
            </g>
          )
        })}
        {idle.length > shownIdle.length && <text x="300" y={300 + RINGS.core + 30} className="orbit__corelabel orbit__corelabel--small">+{idle.length - shownIdle.length} more</text>}

        {open.map((p, i) => {
          const now = last[p.symbol]
          const r = radii[p.symbol] ?? RINGS.buy
          const turn = i / open.length + spin
          const q = point(r, turn)
          const change = now ? ((now - p.entry) / p.entry) * 100 * (p.leverage || 1) : null
          const name = splitId(p.symbol).symbol
          const tone = change === null ? '' : change >= 0 ? 'orbit__planet--gain' : 'orbit__planet--loss'
          const right = q.x >= 300
          return (
            <g key={p.symbol} className={`orbit__planet ${tone} ${p.symbol === selected ? 'is-selected' : ''}`} onClick={() => onSelect?.(p.symbol)} style={{ cursor: 'pointer' }}>
              <title>{`${name}${p.live ? ' (real money)' : ''}: bought at ${priceIn(p.entry, p.symbol)}, now ${priceIn(now, p.symbol)}, ${zoneOf(p, now)}. Stop-loss ${p.stop ? priceIn(p.stop, p.symbol) : 'off'}, take-profit ${p.takeProfit ? priceIn(p.takeProfit, p.symbol) : 'off'}.`}</title>
              <circle cx={q.x} cy={q.y} r={p.symbol === selected ? 11 : 9} className={p.live ? 'orbit__body orbit__body--real' : 'orbit__body'} />
              <text x={q.x + (right ? 15 : -15)} y={q.y - 2} textAnchor={right ? 'start' : 'end'} className="orbit__name">{name}</text>
              <text x={q.x + (right ? 15 : -15)} y={q.y + 12} textAnchor={right ? 'start' : 'end'} className="orbit__pct">{pct(change, 2, true)}</text>
            </g>
          )
        })}
      </svg>
      {!open.length && <p className="group__hint" style={{ textAlign: 'center' }}>No open positions: they appear here when the bot buys something or you open one.</p>}
    </div>
  )
}
