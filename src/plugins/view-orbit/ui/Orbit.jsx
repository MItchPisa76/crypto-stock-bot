import { useEffect, useRef, useState } from 'react'
import './orbit.css'
import { candleTurn, speedMode, LIGHTNING_DEFAULTS, RINGS, SPEED_DEFAULTS, feeRadius, SPEED_LIMITS, bodyRadius, normalizeSpeed, spacedPhases, toneOf, durationText, etaTo, flashLevel, normalizeLightning, point, radiusFor, activeStop, raisedStopRadius, trendOf, zoneOf, TRAIL_MAX, addTrailPoint, normalizeTrail, trailMs, trailPieces, trailsShown } from './orbit.js'
import { useLocalState } from '../../../../client/src/hooks.js'
import { dirSign, pct, priceIn, splitId } from '../../../../client/src/format.js'
import { stopKindName } from '../../../../client/src/stops.js'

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

/**
 * The angle all positions turn by, in turns. It grows with the time that passed at the current speed, so
 * changing the speed changes the pace without making the planets jump.
 */
function useSpin(t, turnMs) {
  const s = useRef({ t, turns: 0 })
  const dt = Math.max(0, t - s.current.t)
  s.current = { t, turns: s.current.turns + dt / turnMs }
  return s.current.turns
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

/** One flash per asset at every refresh (a new status), colored by the price's direction since the previous one. */
function useFlashes(symbols) {
  const prev = useRef({})
  const [flashes, setFlashes] = useState({})
  useEffect(() => {
    const at = performance.now()
    setFlashes((old) => {
      const next = {}
      for (const s of symbols) {
        const dir = trendOf(prev.current[s.symbol], s.lastPrice, old[s.symbol]?.dir ?? null)
        if (dir) next[s.symbol] = { dir, at }
      }
      return next
    })
    prev.current = Object.fromEntries(symbols.map((s) => [s.symbol, s.lastPrice]))
  }, [symbols])
  return flashes
}

// a small lightning bolt, centered on 0,0, about 18 px tall
const BOLT = 'M2.5,-9 L-4.5,1.2 L-0.4,1.2 L-2.5,9 L4.5,-1.4 L0.4,-1.4 Z'

function Lightning({ x, y, flash, still, size = 1, prefs = LIGHTNING_DEFAULTS }) {
  if (!flash || !prefs.on) return null
  const k = flashLevel(performance.now() - flash.at, still, prefs.duration)
  if (k <= 0) return null
  const color = flash.dir === 'up' ? prefs.up : prefs.down
  const s = size * prefs.size
  return (
    <g className="orbit__flash" pointerEvents="none" style={{ opacity: k }}>
      {prefs.style !== 'bolt' && <circle cx={x} cy={y} r={(9 + (still ? 4 : (1 - k) * 12)) * s} fill="none" stroke={color} strokeWidth={2} />}
      {prefs.style !== 'ring' && <path d={BOLT} transform={`translate(${x},${y - 22 * s}) scale(${1.25 * s})`} fill={color} stroke="var(--panel)" strokeWidth={0.8} />}
    </g>
  )
}

/** The stop the bot really uses now: "Trailing stop 101.2 $ (raised from 98 $)"; a short's stop is lowered. */
function stopText(p) {
  const s = activeStop(p)
  if (!s) return 'Stop-loss off'
  const moved = p.stop > 0 && (p.short ? s.price < p.stop : s.price > p.stop) ? ` (${p.short ? 'lowered' : 'raised'} from ${priceIn(p.stop, p.symbol)})` : ''
  return `${stopKindName(s.kind, p.short)} ${priceIn(s.price, p.symbol)}${moved}`
}

/** Details of an open position, shown while the mouse is on it. */
function InfoCard({ p, at, now, trend }) {
  if (!p) return null
  const name = splitId(p.symbol).symbol
  const change = now ? ((now - p.entry) / p.entry) * 100 * (p.leverage || 1) * dirSign(p) : null
  const eta = trend ? etaTo(p, now, trend.perMin) : null
  const arrow = !trend ? '' : trend.dir === 'up' ? '↗ rising' : trend.dir === 'down' ? '↘ falling' : '→ flat'
  const lines = [
    { text: `${name}${p.live ? ' · real money' : ''}`, cls: 'orbit__cardtitle' },
    { text: `Now ${priceIn(now, p.symbol)} (${pct(change, 2, true)})`, cls: change >= 0 ? 'orbit__cardgain' : 'orbit__cardloss' },
    { text: `${p.short ? 'Sold short at' : 'Bought at'} ${priceIn(p.entry, p.symbol)}` },
    { text: `Max ${priceIn(p.highest ?? p.entry, p.symbol)} · Min ${priceIn(p.lowest ?? Math.min(p.entry, now || p.entry), p.symbol)}` },
    { text: trend ? `Trend ${arrow}: ${pct(trend.pct * 100, 2, true)} in ${trend.minutes} min` : 'Trend: not enough candles yet' },
    { text: eta ? `ETA ${eta.target}: ${durationText(eta.minutes)}` : p.runHigh || p.runLow ? 'ETA: past the take-profit, letting it run' : 'ETA: no clear direction now', cls: eta ? (eta.target === 'take-profit' ? 'orbit__cardgain' : 'orbit__cardloss') : '' },
    { text: `${stopText(p)} · Take-profit ${p.takeProfit ? priceIn(p.takeProfit, p.symbol) : 'off'}`, cls: 'orbit__cardsmall' },
  ]
  const w = Math.min(560, Math.max(275, ...lines.map((l) => l.text.length * (l.cls === 'orbit__cardsmall' ? 5.4 : 6.4) + 24))) // wide enough for the longest line
  const lh = 17; const h = lines.length * lh + 14
  // beside the planet, kept inside the view
  let x = at.x + 18; let y = at.y - h / 2
  if (x + w > 596) x = at.x - 18 - w
  x = Math.max(4, Math.min(596 - w, x))
  y = Math.max(4, Math.min(596 - h, y))
  return (
    <g className="orbit__card" pointerEvents="none">
      <rect x={x} y={y} width={w} height={h} rx="8" />
      {lines.map((l, i) => <text key={i} x={x + 12} y={y + 20 + i * lh} className={l.cls || ''}>{l.text}</text>)}
    </g>
  )
}

/** The trails: the real path of each position over the last `lengthMs`, recorded as the view draws. */
function useTrails(points, t, lengthMs) {
  const trails = useRef({})
  const out = {}
  for (const [id, q] of Object.entries(points)) {
    const list = trails.current[id] || []
    out[id] = lengthMs > 0 ? addTrailPoint(list, { t, x: q.x, y: q.y }, lengthMs) : []
  }
  trails.current = out // closed positions drop their trail
  return out
}

const turnText = (s) => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`)

/** Speed: by default one turn = one candle (the longest candle size on the orbit); or a custom speed. */
function SpeedPanel({ prefs, onChange, mode, onMode, candle }) {
  const byCandles = mode === 'candles' && candle
  return (
    <details className="orbit__custom">
      <summary>Speed: {byCandles ? `one turn per ${candle.timeframe} candle` : `one turn in ${turnText(prefs.turnSeconds)}`}</summary>
      <div className="orbit__customgrid">
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input type="radio" name="orbit-speed" checked={mode === 'candles'} onChange={() => onMode('candles')} />
          Match the candles: one turn lasts one candle{candle ? ` (${candle.timeframe}, the longest candle size here)` : ' (no candle size known yet)'}
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input type="radio" name="orbit-speed" checked={mode === 'custom'} onChange={() => onMode('custom')} />
          Custom speed
        </label>
        {mode === 'custom' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>Slower
            <input type="range" min={-SPEED_LIMITS[1]} max={-SPEED_LIMITS[0]} step="15" value={-prefs.turnSeconds} onChange={(e) => onChange({ turnSeconds: -Number(e.target.value) })} aria-label="Speed of the orbit (seconds per turn)" style={{ accentColor: 'var(--ink)' }} />
            Faster
            <span>one turn in {turnText(prefs.turnSeconds)}</span>
          </label>
        )}
        <div><button type="button" className="btn btn--small btn--quiet" onClick={() => { onMode('candles'); onChange(SPEED_DEFAULTS) }}>Back to default</button></div>
      </div>
    </details>
  )
}

function TrailPanel({ prefs, onChange, turnMs }) {
  return (
    <details className="orbit__custom">
      <summary>Trail: {prefs.length ? `${prefs.length}°` : 'off'}</summary>
      <div className="orbit__customgrid">
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>Length
          <input type="range" min="0" max={TRAIL_MAX} step="15" value={prefs.length} onChange={(e) => onChange({ length: Number(e.target.value) })} aria-label="Trail length in degrees of the orbit" />
          <span>{prefs.length ? `${prefs.length}° of the orbit (${Math.round(trailMs(prefs.length, turnMs) / 1000)} s)` : 'Off'}</span>
        </label>
        <div><button type="button" className="btn btn--small btn--quiet" onClick={() => onChange({ length: 90 })}>Back to default</button></div>
      </div>
    </details>
  )
}

/** "Lightning" panel: your own colors, shape, size and duration, saved in this browser. */
function LightningPanel({ prefs, onChange }) {
  const set = (patch) => onChange({ ...prefs, ...patch })
  const row = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }
  return (
    <details className="orbit__custom">
      <summary>Lightning: {prefs.on ? 'on' : 'off'}</summary>
      <div className="orbit__customgrid">
        <label className="check"><input type="checkbox" checked={prefs.on} onChange={(e) => set({ on: e.target.checked })} /> Show a lightning at each refresh</label>
        <label style={row}>Shape
          <select value={prefs.style} onChange={(e) => set({ style: e.target.value })}>
            <option value="both">Bolt and ring</option>
            <option value="bolt">Bolt only</option>
            <option value="ring">Ring only</option>
          </select>
        </label>
        <label style={row}>On
          <select value={prefs.which} onChange={(e) => set({ which: e.target.value })}>
            <option value="all">Every asset</option>
            <option value="open">Open positions only</option>
          </select>
        </label>
        <label style={row}>Price up <input type="color" value={prefs.up} onChange={(e) => set({ up: e.target.value })} aria-label="Color when the price goes up" /></label>
        <label style={row}>Price down <input type="color" value={prefs.down} onChange={(e) => set({ down: e.target.value })} aria-label="Color when the price goes down" /></label>
        <label style={row}>Size
          <input type="range" min="0.5" max="2" step="0.1" value={prefs.size} onChange={(e) => set({ size: Number(e.target.value) })} />
          <span>{Math.round(prefs.size * 100)}%</span>
        </label>
        <label style={row}>Lasts
          <input type="range" min="200" max="3000" step="100" value={prefs.duration} onChange={(e) => set({ duration: Number(e.target.value) })} />
          <span>{(prefs.duration / 1000).toFixed(1)} s</span>
        </label>
        <div><button type="button" className="btn btn--small btn--quiet" onClick={() => onChange(LIGHTNING_DEFAULTS)}>Back to default</button></div>
      </div>
    </details>
  )
}

export default function OrbitView({ positions = [], symbols = [], selected, onSelect, onPosition, onNew }) {
  const [paused, setPaused] = useState(reducedMotion)
  const [hover, setHover] = useState(null) // open position under the mouse: the view holds still meanwhile
  const t = useClock(!paused && !hover)
  const flashes = useFlashes(symbols)
  const [savedLightning, saveLightning] = useLocalState('bot-orbit-lightning', '')
  const lightning = normalizeLightning(savedLightning)
  const setLightning = (v) => saveLightning(JSON.stringify(normalizeLightning(v)))
  const last = Object.fromEntries(symbols.map((s) => [s.symbol, s.lastPrice]))
  const open = [...positions].sort((a, b) => (a.openedAt ?? 0) - (b.openedAt ?? 0))
  const targets = Object.fromEntries(open.map((p) => [p.symbol, radiusFor(p, last[p.symbol])]))
  const radii = useSmooth(targets, t)
  const openIds = new Set(open.map((p) => p.symbol))
  const idle = symbols.filter((s) => !openIds.has(s.symbol))
  const shownIdle = idle.slice(0, 24)
  const bySymbol = Object.fromEntries(symbols.map((s) => [s.symbol, s]))
  const [savedSpeed, saveSpeed] = useLocalState('bot-orbit-speed', '')
  const speed = normalizeSpeed(savedSpeed)
  const [savedMode, saveMode] = useLocalState('bot-orbit-speed-mode', 'candles')
  const mode = speedMode(savedMode)
  const candle = candleTurn(symbols, new Set(positions.map((p) => p.symbol)))
  // one turn = one candle of the longest size on the orbit (the custom speed when chosen, or while no size is known)
  const turnMs = mode === 'candles' && candle ? candle.ms : speed.turnSeconds * 1000
  const spin = useSpin(t, turnMs)
  const [savedTrail, saveTrail] = useLocalState('bot-orbit-trail', '')
  const trailPrefs = normalizeTrail(savedTrail)
  // while the mouse is on a position everything holds still (also against price moves), so the card stays put
  const frozen = useRef({})
  const phases = spacedPhases(open.map((p) => p.symbol)) // equal distances on the circle
  const fresh = Object.fromEntries(open.map((p) => [p.symbol, point(radii[p.symbol] ?? RINGS.buy, phases[p.symbol] + spin)]))
  const places = hover ? Object.fromEntries(open.map((p) => [p.symbol, frozen.current[p.symbol] || fresh[p.symbol]])) : fresh
  if (!hover) frozen.current = fresh
  const trails = useTrails(places, t, trailMs(trailPrefs.length, turnMs))

  return (
    <div className="orbit">
      <div className="orbit__bar">
        <p className="group__hint" style={{ margin: 0 }}>
          Open positions circle in color: the outer green ring is their take-profit, the middle ring the buy price, the inner red ring the stop-loss the bot really uses now (a trailing stop follows the price up), the same rings for every position. When a stop has climbed above the buy price, a short red mark on the position's line shows where it sits. The short amber mark on a position's line is where its gain covers the buy and sell fees: each position has its own, as its fees and take-profit differ. The positions share the circle at equal distances and all turn together: one turn lasts one candle (the longest candle size here) unless you pick a custom speed. A light green planet is in profit, but the gain does not cover the fees yet. A bigger planet has a longer estimated time to its take-profit or stop-loss. Point at one for that time, its highest and lowest price since the buy and its trend (only its trail stays visible meanwhile); click it for all its properties. Click a gray asset to open a new position. Assets you only watch are gray, on the buy price ring. A short (sold first) is drawn the same way: it moves out towards its take-profit when the price falls and in towards its stop when the price rises. Lightning, Trail and Speed below change the view.
        </p>
        <button className="btn btn--small" onClick={() => setPaused(!paused)} aria-pressed={paused}>{paused ? 'Play' : 'Pause'}</button>
      </div>
      <div className="orbit__panels">
        <LightningPanel prefs={lightning} onChange={setLightning} />
        <TrailPanel prefs={trailPrefs} turnMs={turnMs} onChange={(v) => saveTrail(JSON.stringify(normalizeTrail(v)))} />
        <SpeedPanel prefs={speed} onChange={(v) => saveSpeed(JSON.stringify(normalizeSpeed(v)))} mode={mode} onMode={saveMode} candle={candle} />
      </div>
      <svg viewBox="0 0 600 600" className="orbit__svg" role="img" aria-label={`Orbit view: ${open.length} open ${open.length === 1 ? 'position' : 'positions'}, ${idle.length} other ${idle.length === 1 ? 'asset' : 'assets'}`}>
        <circle cx="300" cy="300" r={RINGS.target} className="orbit__ring orbit__ring--target" />
        <circle cx="300" cy="300" r={RINGS.buy} className="orbit__ring orbit__ring--buy" />
        <circle cx="300" cy="300" r={RINGS.stop} className="orbit__ring orbit__ring--stop" />
        <text x="300" y={300 - RINGS.target - 6} className="orbit__ringlabel orbit__ringlabel--target">Take-profit</text>
        <text x="300" y={300 - RINGS.buy - 6} className="orbit__ringlabel">Buy price</text>
        <text x="300" y={300 - RINGS.stop - 6} className="orbit__ringlabel orbit__ringlabel--stop">Stop-loss</text>
        <circle cx="300" cy="300" r={RINGS.core - 12} className="orbit__core" />
        <text x="300" y="297" className="orbit__corelabel">{open.length} open</text>
        <text x="300" y="311" className="orbit__corelabel orbit__corelabel--small">{idle.length} watching</text>
        {shownIdle.map((s, i) => {
          // gray, on the buy price ring, spaced evenly and turning with the positions
          const q = point(RINGS.buy, i / Math.max(shownIdle.length, 1) + 0.5 / Math.max(shownIdle.length, 1) + spin)
          const name = splitId(s.symbol).symbol
          return (
            <g key={s.symbol} className="orbit__idle" onClick={() => (onNew ? onNew(s.symbol) : onSelect?.(s.symbol))} style={{ cursor: 'pointer' }}
              role="button" tabIndex={0} aria-label={`${splitId(s.symbol).symbol}: no position, open one`} onKeyDown={(e) => { if (e.key === 'Enter') onNew?.(s.symbol) }}>
              <title>{`${name}: watching, no position. Price ${priceIn(s.lastPrice, s.symbol)}`}</title>
              <circle cx={q.x} cy={q.y} r={s.symbol === selected ? 6 : 4.5} />
              {lightning.which === 'all' && <Lightning x={q.x} y={q.y} flash={flashes[s.symbol]} still={paused} size={0.6} prefs={lightning} />}
              <text x={q.x} y={q.y + (q.y >= 300 ? 16 : -9)}>{name.slice(0, 9)}</text>
            </g>
          )
        })}
        {idle.length > shownIdle.length && <text x="300" y={300 + RINGS.core + 6} className="orbit__corelabel orbit__corelabel--small">+{idle.length - shownIdle.length} more not shown</text>}

        {/* pointing at a position shows only its own trail */}
        {trailsShown(open, hover).map((p) => {
          const now = last[p.symbol]
          const up = now ? (p.short ? now <= p.entry : now >= p.entry) : null
          return (
            <g key={`trail-${p.symbol}`} className={`orbit__trail ${up === null ? '' : up ? 'orbit__trail--gain' : 'orbit__trail--loss'}`} pointerEvents="none">
              {trailPieces(trails[p.symbol] || []).map((piece, k) => <path key={k} d={piece.d} style={{ opacity: piece.opacity }} />)}
            </g>
          )
        })}
        {open.map((p) => {
          const now = last[p.symbol]
          const q = places[p.symbol]
          const change = now ? ((now - p.entry) / p.entry) * 100 * (p.leverage || 1) * dirSign(p) : null
          const name = splitId(p.symbol).symbol
          const tone = { gain: 'orbit__planet--gain', fees: 'orbit__planet--fees', loss: 'orbit__planet--loss' }[toneOf(p, now)] || ''
          const right = q.x >= 300
          const trend = bySymbol[p.symbol]?.trend
          const eta = now ? etaTo(p, now, trend?.perMin) : null
          const size = bodyRadius(eta?.minutes) + (p.symbol === selected ? 2 : 0)
          // a stop raised to or above the buy price: a red mark across the position's spoke where it sits
          const raised = raisedStopRadius(p)
          const turn = Math.atan2(q.x - 300, 300 - q.y) / (2 * Math.PI)
          const mark = raised ? [point(raised, turn - 0.012), point(raised, turn + 0.012)] : null
          // where the gain covers the buy and sell fees: an amber mark across the position's own line (each its own),
          // 44 px long so its ends still show when the planet sits on it
          const feeR = feeRadius(p)
          const feeHalf = feeR ? 22 / (2 * Math.PI * feeR) : 0
          const feeMark = feeR ? [point(feeR, turn - feeHalf), point(feeR, turn + feeHalf)] : null
          return (
            <g key={p.symbol} className={`orbit__planet ${tone} ${p.symbol === selected ? 'is-selected' : ''}`} onClick={() => (onPosition ? onPosition(p.symbol) : onSelect?.(p.symbol))} onKeyDown={(e) => { if (e.key === 'Enter') onPosition?.(p.symbol) }} style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHover(p.symbol)} onMouseLeave={() => setHover((h) => (h === p.symbol ? null : h))}
              onFocus={() => setHover(p.symbol)} onBlur={() => setHover((h) => (h === p.symbol ? null : h))} tabIndex={0}
              aria-label={`${name}: ${pct(change, 2, true)}, ${zoneOf(p, now)}`}>
              {feeMark && <line x1={feeMark[0].x} y1={feeMark[0].y} x2={feeMark[1].x} y2={feeMark[1].y} className="orbit__feemark"><title>{`Fees covered at ${priceIn(p.breakEven, p.symbol)}`}</title></line>}
              {mark && <line x1={mark[0].x} y1={mark[0].y} x2={mark[1].x} y2={mark[1].y} className="orbit__stopmark"><title>{stopText(p)}</title></line>}
              <circle cx={q.x} cy={q.y} r={size} className={p.live ? 'orbit__body orbit__body--real' : 'orbit__body'} />
              <Lightning x={q.x} y={q.y} flash={flashes[p.symbol]} still={paused} prefs={lightning} />
              <text x={q.x + (right ? size + 6 : -size - 6)} y={q.y - 2} textAnchor={right ? 'start' : 'end'} className="orbit__name">{name}</text>
              <text x={q.x + (right ? size + 6 : -size - 6)} y={q.y + 12} textAnchor={right ? 'start' : 'end'} className="orbit__pct">{pct(change, 2, true)}</text>
            </g>
          )
        })}
        {hover && openIds.has(hover) && places[hover] && (
          <InfoCard p={open.find((x) => x.symbol === hover)} at={places[hover]} now={last[hover]} trend={bySymbol[hover]?.trend} />
        )}
      </svg>
      {!open.length && <p className="group__hint" style={{ textAlign: 'center' }}>No open positions: they appear here when the bot buys something or you open one.</p>}
    </div>
  )
}
