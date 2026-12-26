import { useEffect, useRef, useState } from 'react'
import './orbit.css'
import { stepDue, candleTurn, turnMsFor, refreshTurn, glideTurns, stepIndexAt, candleMs, TAIL_STEPS, REFRESH_STEPS, LIGHTNING_DEFAULTS, RINGS, bodyRadius, spacedPhases, toneOf, durationText, etaTo, flashLevel, point, radiusFor, activeStop, raisedStopRadius, trendOf, zoneOf, trailMs, trailPieces, trailsShown, tailPoints, idleRadius, maxMove, AVERAGES, averagePath, etaLabel, averageLabels, feeSpokes, feeRingAt, feeRingPath } from './orbit.js'
import { useTails } from './useTails.js'
import { useZoom } from './useZoom.js'
import { FRAME, FULL, shownBox, isZoomed, viewBoxOf, stretchOf } from './zoom.js'
import { ToolButtons } from './OrbitTools.jsx'
import { useToolState } from './toolState.js'
import { useOrbitPrefs } from './usePrefs.js'
import { dirSign, pct, priceIn, splitId } from '../../../../client/src/format.js'
import { stopKindName } from '../../../../client/src/stops.js'
import { usePluginColors } from '../../../../client/src/usePluginColors.js'
import { COLORS } from './colors.js'
import { lastSignal, lastSignalText } from './lastSignal.js'
import { trailingOf, trailingText } from '../../../../client/src/trailing.js'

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

/**
 * Matching the refresh: one step when new prices have come, at most one per refresh (`refreshMs`; live prices can
 * change several times a second), and one anyway when no new prices came for a while (a closed market, stepDue). -> { n, at, steps }: n = the step number, at = the clock `t` when it came (for
 * the glide), steps = { base, times } for stepIndexAt (when the last steps came, enough for a tail).
 * Paused (`on` false) it waits.
 */
function useValueSteps(symbols, t, on, refreshMs) {
  const key = symbols.map((s) => `${s.symbol}:${s.lastPrice}`).join('|')
  const s = useRef(null)
  if (!s.current) { const now = Date.now(); s.current = { key, n: 0, at: t, steps: { start: now, base: 0, times: [now] } } }
  else if (on && stepDue(key !== s.current.key, Date.now() - s.current.steps.times.at(-1), refreshMs)) {
    const { base, times } = s.current.steps
    const all = [...times, Date.now()]
    const drop = Math.max(0, all.length - (TAIL_STEPS + 2)) // older steps are past every tail
    s.current = { key, n: s.current.n + 1, at: t, steps: { start: s.current.steps.start, base: base + drop, times: all.slice(drop) } }
  }
  return s.current
}

/**
 * A value as it was when the current step began (`step` = the step number), so what is drawn from it stands
 * still between steps and changes at the next one. Without steps (`step` null) the value itself.
 */
function useAtStep(step, value) {
  const at = useRef({ step: null, value })
  if (step === null) return value
  if (at.current.step !== step) at.current = { step, value }
  return at.current.value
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

/** The middle ring's name: the buy price of the open positions and / or the price of the watched assets when shown. */
const middleLabel = (open, idle) => (open && idle ? 'Buy / start price' : open ? 'Buy price' : 'Start price')

/** Details of an open position, shown while the mouse is on it. */
/** `seen` = its strategy's last signal (status `signalSeen`); `lineNames` = the asset's own two line names, shown while its average orbits are on (they can differ per asset). */
function InfoCard({ p, at, now, trend, seen, lineNames, view = FULL }) {
  if (!p) return null
  const name = splitId(p.symbol).symbol
  const change = now ? ((now - p.entry) / p.entry) * 100 * (p.leverage || 1) * dirSign(p) : null
  const eta = trend ? etaTo(p, now, trend.perMin) : null
  const arrow = !trend ? '' : trend.dir === 'up' ? '↗ rising' : trend.dir === 'down' ? '↘ falling' : '→ flat'
  const signal = lastSignal(seen, p)
  const lines = [
    { text: `${name}${p.live ? ' · real money' : ''}`, cls: 'orbit__cardtitle' },
    { text: `Now ${priceIn(now, p.symbol)} (${pct(change, 2, true)})`, cls: change >= 0 ? 'orbit__cardgain' : 'orbit__cardloss' },
    { text: `${p.short ? 'Sold short at' : 'Bought at'} ${priceIn(p.entry, p.symbol)}` },
    { text: `Max ${priceIn(p.highest ?? p.entry, p.symbol)} · Min ${priceIn(p.lowest ?? Math.min(p.entry, now || p.entry), p.symbol)}` },
    { text: trend ? `Trend ${arrow}: ${pct(trend.pct * 100, 2, true)} in ${trend.minutes} min` : 'Trend: not enough candles yet' },
    { text: eta ? `ETA ${eta.target}: ${durationText(eta.minutes)}` : p.runHigh || p.runLow ? 'ETA: past the take-profit, letting it run' : 'ETA: no clear direction now', cls: eta ? (eta.target === 'take-profit' ? 'orbit__cardgain' : 'orbit__cardloss') : '' },
    { text: lastSignalText(signal) },
    ...(signal?.note ? [{ text: signal.note, cls: 'orbit__cardsmall' }] : []),
    { text: `${stopText(p)} · Take-profit ${p.takeProfit ? priceIn(p.takeProfit, p.symbol) : 'off'}`, cls: 'orbit__cardsmall' },
    ...(trailingOf(p) ? [{ text: trailingText(p), cls: 'orbit__cardsmall' }] : []),
    ...(lineNames ? [{ text: `Fast line ${lineNames[0]} · Slow line ${lineNames[1]}`, cls: 'orbit__cardsmall' }] : []),
  ]
  const w = Math.min(560, Math.max(275, ...lines.map((l) => l.text.length * (l.cls === 'orbit__cardsmall' ? 5.4 : 6.4) + 24))) // wide enough for the longest line
  const lh = 17; const h = lines.length * lh + 14
  // the card keeps its size on screen whatever the zoom: drawn at s = 1 / zoom, beside the planet, inside the shown part
  const b = shownBox(view)
  const s = b.width / FRAME.width
  const left = b.x + 4 * s; const right = b.x + b.width - 4 * s
  const top = b.y + 4 * s; const bottom = b.y + b.height - 4 * s
  let x = at.x + 18 * s; let y = at.y - (h / 2) * s
  if (x + w * s > right) x = at.x - (18 + w) * s
  x = Math.max(left, Math.min(right - w * s, x))
  y = Math.max(top, Math.min(bottom - h * s, y))
  return (
    <g className="orbit__card" pointerEvents="none" transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x={0} y={0} width={w} height={h} rx="8" />
      {lines.map((l, i) => <text key={i} x={12} y={20 + i * lh} className={l.cls || ''}>{l.text}</text>)}
    </g>
  )
}

/**
 * `idleTails` false = no tails (price or averages) for watched assets: the all-positions view shows tails on open positions only.
 * `sharedTools` true = the tool buttons are drawn apart, in the chart switch row (OrbitTools), on the shared zoom and pause;
 * false = they sit above this view, on its own zoom and pause. `labels` = the two lines' names (averageLabels).
 */
export default function OrbitView({ positions = [], symbols = [], selected, onSelect, onPosition, onNew, idleTails = true, sharedTools = false, labels = averageLabels(), refreshSeconds }) {
  const own = { view: useState(FULL), paused: useState(reducedMotion) }
  const shared = useToolState()
  const [view, setView] = sharedTools ? [shared.view, shared.setView] : own.view
  const [paused, setPaused] = sharedTools ? [shared.paused, shared.setPaused] : own.paused
  const [hover, setHover] = useState(null) // open position under the mouse: the view holds still meanwhile
  const zoom = useZoom([view, setView])
  const zoomed = isZoomed(zoom.view)
  const stretch = stretchOf(zoom.view) // zoomed in, the orbits widen into ellipses (zoom.js)
  const t = useClock(!paused && !hover)
  const flashes = useFlashes(symbols)
  const { lightning, speed, mode, trail: trailPrefs, averages, trailMark } = useOrbitPrefs() // chosen in the plugin's Settings dialog (OrbitSettings.jsx)
  const candle = candleTurn(symbols, new Set(positions.map((p) => p.symbol)))
  const refreshMs = refreshTurn(refreshSeconds)
  // one turn = one candle of the longest size on the orbit, or one refresh, or the custom speed (also while unknown)
  const turnMs = turnMsFor(mode, { candle, refreshMs, turnSeconds: speed.turnSeconds })
  // matching the refresh, the planets take one step at each new set of prices instead of turning all the time,
  // and the tails stay where the planets left them (they do not turn); the other speeds turn smoothly
  const smooth = useSpin(t, turnMs)
  const stepping = mode === 'refresh' && !!refreshMs
  const valueSteps = useValueSteps(symbols, t, !paused && !hover, refreshMs)
  const spin = stepping ? glideTurns(valueSteps.n, t - valueSteps.at) : smooth
  const step = stepping ? valueSteps.n : null
  const last = useAtStep(step, Object.fromEntries(symbols.map((s) => [s.symbol, s.lastPrice])))
  const open = [...positions].sort((a, b) => (a.openedAt ?? 0) - (b.openedAt ?? 0))
  const targets = Object.fromEntries(open.map((p) => [p.symbol, radiusFor(p, last[p.symbol])]))
  const radii = useSmooth(targets, t)
  const openIds = new Set(open.map((p) => p.symbol))
  const idle = symbols.filter((s) => !openIds.has(s.symbol))
  const shownIdle = idle.slice(0, 24)
  const bySymbol = Object.fromEntries(symbols.map((s) => [s.symbol, s]))
  // while the mouse is on a position everything holds still (also against price moves), so the card stays put
  const frozen = useRef({})
  const phases = spacedPhases(open.map((p) => p.symbol)) // equal distances on the circle
  // where each position sits as { r, a } (radius, angle in turns); turned into x, y with the zoom's stretch
  const fresh = Object.fromEntries(open.map((p) => [p.symbol, { r: radii[p.symbol] ?? RINGS.buy, a: phases[p.symbol] + spin }]))
  const polar = hover ? Object.fromEntries(open.map((p) => [p.symbol, frozen.current[p.symbol] || fresh[p.symbol]])) : fresh
  const places = Object.fromEntries(Object.entries(polar).map(([id, o]) => [id, point(o.r, o.a, 300, stretch)]))
  const frozenSpin = useRef(0)
  if (!hover) { frozen.current = fresh; frozenSpin.current = spin }
  const turnNow = hover ? frozenSpin.current : spin
  // the Fees covered ring bends to each position's own fees-covered level on its spoke (orbit.js feeRingAt)
  const spokes = feeSpokes(open, (id) => polar[id]?.a ?? 0)
  // its label above the top of the ring, or under the bottom when the ring dips to the buy ring at the top
  const feeTop = feeRingAt(spokes, 0)
  const feeBottom = feeRingAt(spokes, 0.5)
  const feeLabelY = feeTop - RINGS.buy > 14 ? 300 - feeTop - 6 : feeBottom - RINGS.buy > 14 ? 300 + feeBottom + 14 : null
  const feesShown = spokes.some((x) => x.r !== RINGS.buy) // all without fees: the ring is the buy ring itself

  // tails: an open position's covers its whole life; a watched asset's covers the trail angle option (0 = none)
  const stepTimes = valueSteps.steps.times
  const nowMs = stepping ? stepTimes[stepTimes.length - 1] : Date.now() // the tails' time: the step's start while stepping
  // stepping: a tail point sits at the angle its planet had when that price came (phase = the planet's place);
  // the prices from before the view opened one step apart, like the line chart's candles
  const angleAt = (id, phase) => {
    if (!stepping) return undefined
    const history = series(id).filter((p) => p.t < valueSteps.steps.start).map((p) => p.t)
    return (time) => {
      const i = stepIndexAt(time, valueSteps.steps, history)
      return i === null ? null : phase + i / REFRESH_STEPS
    }
  }
  const idleMs = trailMs(trailPrefs.length, turnMs)
  const idleTurns = (i) => i / Math.max(shownIdle.length, 1) + 0.5 / Math.max(shownIdle.length, 1)
  const anyAverage = averages.fast || averages.slow
  // a watched asset's average orbits cover the tail angle, or a quarter turn while its tail is off
  const idleWindow = idleMs > 0 ? idleMs : anyAverage ? turnMs / 4 : 0
  // stepping: a watched asset's tail is one step per candle before the view opened, so ask for enough candles
  const idleDeg = trailPrefs.length || 90
  const idleSince = (s) => (stepping
    ? valueSteps.steps.start - (Math.ceil((idleDeg / 360) * REFRESH_STEPS) + 1) * (candleMs(s.timeframe) || refreshMs)
    : nowMs - idleWindow)
  const want = {
    // still loaded when not drawn (idleTails off): the scale of a watched asset's distance comes from it
    ...(idleWindow > 0 ? Object.fromEntries(shownIdle.map((s) => [s.symbol, idleSince(s)])) : {}),
    ...Object.fromEntries(open.map((p) => [p.symbol, p.openedAt ?? nowMs])),
  }
  const tails = useTails(want, symbols)
  const series = (id) => tails.series(id).filter((p) => p.t < nowMs) // prices newer than the step wait for the next one
  const lines = tails.lines
  // a watched asset's middle ring is its price when this view was shown: the planet, its tail and its average
  // orbits move out (higher) or in (lower) from there, all on one scale per asset
  const starts = useRef({})
  for (const s of shownIdle) if (!(starts.current[s.symbol] > 0) && last[s.symbol] > 0) starts.current[s.symbol] = last[s.symbol]
  const idleScale = (id) => {
    const start = starts.current[id]
    const shown = [...series(id), ...AVERAGES.filter(([key]) => averages[key]).flatMap(([key]) => lines(id, key)), { price: last[id] }]
    return { start, m: maxMove(shown.filter((p) => p.price > 0), start) }
  }
  const idleR = (id) => { const { start, m } = idleScale(id); return idleRadius(last[id], start, m) }
  const tailOf = (id) => {
    const p = open.find((x) => x.symbol === id)
    const s = series(id)
    if (p) return tailPoints(s, { now: nowMs, since: want[id], turnMs, turns: phases[id] + turnNow, radiusOf: (price) => radiusFor(p, price), headR: radii[id] ?? RINGS.buy, stretch, angleAt: angleAt(id, phases[id]) })
    const i = shownIdle.findIndex((x) => x.symbol === id)
    const cur = last[id]
    if (i < 0 || !(cur > 0) || !(idleMs > 0)) return []
    const { start, m } = idleScale(id)
    return tailPoints(s, { now: nowMs, since: want[id], turnMs, turns: idleTurns(i) + turnNow, radiusOf: (price) => idleRadius(price, start, m), headR: idleR(id), stretch, angleAt: angleAt(id, idleTurns(i)), spanDeg: trailPrefs.length })
  }
  // the strategy's fast / slow line of one asset as its own orbit, on the same scales as its price
  const averageOf = (id, key) => {
    const p = open.find((x) => x.symbol === id)
    const line = lines(id, key)
    if (p) return averagePath(line, { now: nowMs, since: want[id], turnMs, turns: phases[id] + turnNow, radiusOf: (price) => radiusFor(p, price), stretch, angleAt: angleAt(id, phases[id]) })
    const i = shownIdle.findIndex((x) => x.symbol === id)
    const cur = last[id]
    if (i < 0 || !(cur > 0) || want[id] === undefined) return null
    const { start, m } = idleScale(id)
    return averagePath(line, { now: nowMs, since: want[id], turnMs, turns: idleTurns(i) + turnNow, radiusOf: (price) => idleRadius(price, start, m), stretch, angleAt: angleAt(id, idleTurns(i)), spanDeg: trailPrefs.length || 90 })
  }
  // which assets show their average orbits: all, or only the position pointed at
  const averageIds = hover ? [hover] : [...open.map((p) => p.symbol), ...(idleTails ? shownIdle.map((s) => s.symbol) : [])]

  const colors = usePluginColors('view-orbit', COLORS)
  return (
    <div className="orbit" style={colors}>
      {!sharedTools && <ToolButtons view={view} setView={setView} paused={paused} setPaused={setPaused} labels={labels} />}
      <svg ref={zoom.svg} {...zoom.handlers} viewBox={viewBoxOf(zoom.view)} preserveAspectRatio="xMidYMid meet" className={`orbit__svg${zoomed ? ' orbit__svg--zoomed' : ''}`} role="img" aria-label={`Orbit view: ${open.length} open ${open.length === 1 ? 'position' : 'positions'}, ${idle.length} other ${idle.length === 1 ? 'asset' : 'assets'}`}>
        {/* the four fixed rings of the open positions; with none open only the middle ring (start prices) is drawn */}
        {open.length > 0 && (
          <>
            <ellipse cx="300" cy="300" rx={RINGS.target * stretch} ry={RINGS.target} className="orbit__ring orbit__ring--target" />
            {feesShown && <path d={feeRingPath(spokes, { stretch })} className="orbit__ring orbit__ring--fees" />}
            <ellipse cx="300" cy="300" rx={RINGS.stop * stretch} ry={RINGS.stop} className="orbit__ring orbit__ring--stop" />
            <text x="300" y={300 - RINGS.target - 6} className="orbit__ringlabel orbit__ringlabel--target">Take-profit</text>
            {feesShown && feeLabelY !== null && <text x="300" y={feeLabelY} className="orbit__ringlabel orbit__ringlabel--fees">Fees covered</text>}
            <text x="300" y={300 - RINGS.stop - 6} className="orbit__ringlabel orbit__ringlabel--stop">Stop-loss</text>
          </>
        )}
        <ellipse cx="300" cy="300" rx={RINGS.buy * stretch} ry={RINGS.buy} className="orbit__ring orbit__ring--buy" />
        <text x="300" y={300 - RINGS.buy - 6} className="orbit__ringlabel">{middleLabel(open.length, shownIdle.length)}</text>
        <circle cx="300" cy="300" r={RINGS.core - 12} className="orbit__core" />
        <text x="300" y="297" className="orbit__corelabel">{open.length} open</text>
        <text x="300" y="311" className="orbit__corelabel orbit__corelabel--small">{idle.length} watching</text>
        {shownIdle.map((s, i) => {
          // gray, around the middle ring (its price when the view was shown), spaced evenly and turning with the positions
          const q = point(idleR(s.symbol), idleTurns(i) + turnNow, 300, stretch)
          const start = starts.current[s.symbol]
          const moved = start > 0 && s.lastPrice > 0 ? ((s.lastPrice - start) / start) * 100 : null
          const name = splitId(s.symbol).symbol
          return (
            <g key={s.symbol} className="orbit__idle" onClick={() => (onNew ? onNew(s.symbol) : onSelect?.(s.symbol))} style={{ cursor: 'pointer' }}
              role="button" tabIndex={0} aria-label={`${splitId(s.symbol).symbol}: no position, open one`} onKeyDown={(e) => { if (e.key === 'Enter') onNew?.(s.symbol) }}>
              <title>{`${name}: watching, no position. Price ${priceIn(s.lastPrice, s.symbol)}${moved !== null ? `, ${pct(moved, 2, true)} since the view was shown (${priceIn(start, s.symbol)})` : ''}. ${lastSignalText(lastSignal(s.signalSeen))}`}</title>
              <circle cx={q.x} cy={q.y} r={s.symbol === selected ? 6 : 4.5} />
              {lightning.which === 'all' && <Lightning x={q.x} y={q.y} flash={flashes[s.symbol]} still={paused} size={0.6} prefs={lightning} />}
              <text x={q.x} y={q.y + (q.y >= 300 ? 16 : -9)}>{name.slice(0, 9)}</text>
            </g>
          )
        })}
        {idle.length > shownIdle.length && <text x="300" y={300 + RINGS.core + 6} className="orbit__corelabel orbit__corelabel--small">+{idle.length - shownIdle.length} more not shown</text>}

        {/* the watched assets' tails (hidden while pointing at a position) */}
        {!hover && idleTails && shownIdle.map((s) => (
          <g key={`tail-${s.symbol}`} className="orbit__trail orbit__trail--idle" pointerEvents="none">
            {trailPieces(tailOf(s.symbol)).map((piece, k) => <path key={k} d={piece.d} style={{ opacity: piece.opacity }} />)}
          </g>
        ))}
        {/* the strategy's fast / slow average of each asset as a tail of its own, no ball (on/off in the bar) */}
        {AVERAGES.filter(([key]) => averages[key]).map(([key]) => averageIds.map((id) => {
          const path = averageOf(id, key)
          if (!path) return null
          return (
            <g key={`avg-${key}-${id}`} className={`orbit__avg orbit__avg--${key}`} pointerEvents="none">
              {trailPieces(path.points, 12, 0.85).map((piece, k) => <path key={k} d={piece.d} style={{ opacity: piece.opacity }} />)}
            </g>
          )
        }))}
        {/* pointing at a position shows only its own tail */}
        {trailsShown(open, hover).map((p) => {
          const now = last[p.symbol]
          const up = now ? (p.short ? now <= p.entry : now >= p.entry) : null
          return (
            <g key={`trail-${p.symbol}`} className={`orbit__trail ${up === null ? '' : up ? 'orbit__trail--gain' : 'orbit__trail--loss'}`} pointerEvents="none">
              {trailPieces(tailOf(p.symbol)).map((piece, k) => <path key={k} d={piece.d} style={{ opacity: piece.opacity }} />)}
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
          const turn = polar[p.symbol].a
          const mark = raised ? [point(raised, turn - 0.012, 300, stretch), point(raised, turn + 0.012, 300, stretch)] : null
          return (
            <g key={p.symbol} className={`orbit__planet ${tone} ${p.symbol === selected ? 'is-selected' : ''}`} onClick={() => (onPosition ? onPosition(p.symbol) : onSelect?.(p.symbol))} onKeyDown={(e) => { if (e.key === 'Enter') onPosition?.(p.symbol) }} style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHover(p.symbol)} onMouseLeave={() => setHover((h) => (h === p.symbol ? null : h))}
              onFocus={() => setHover(p.symbol)} onBlur={() => setHover((h) => (h === p.symbol ? null : h))} tabIndex={0}
              aria-label={`${name}: ${pct(change, 2, true)}, ${zoneOf(p, now)}`}>
              {mark && <line x1={mark[0].x} y1={mark[0].y} x2={mark[1].x} y2={mark[1].y} className="orbit__stopmark"><title>{stopText(p)}</title></line>}
              {trailMark && trailingOf(p) && <circle cx={q.x} cy={q.y} r={size + 4} className="orbit__trailmark"><title>{trailingText(p)}</title></circle>}
              <circle cx={q.x} cy={q.y} r={size} className={p.live ? 'orbit__body orbit__body--real' : 'orbit__body'} />
              <Lightning x={q.x} y={q.y} flash={flashes[p.symbol]} still={paused} prefs={lightning} />
              {/* name, then the ETA under it (when there is one), then the change: the three lines centred on the planet */}
              <text x={q.x + (right ? size + 6 : -size - 6)} y={q.y + (eta ? -9 : -2)} textAnchor={right ? 'start' : 'end'} className="orbit__name">{name}</text>
              {eta && <text x={q.x + (right ? size + 6 : -size - 6)} y={q.y + 4} textAnchor={right ? 'start' : 'end'} className={`orbit__eta orbit__eta--${eta.target === 'take-profit' ? 'gain' : 'loss'}`}>{etaLabel(eta)}</text>}
              <text x={q.x + (right ? size + 6 : -size - 6)} y={q.y + (eta ? 17 : 12)} textAnchor={right ? 'start' : 'end'} className="orbit__pct">{pct(change, 2, true)}</text>
            </g>
          )
        })}
        {hover && openIds.has(hover) && places[hover] && (
          <InfoCard p={open.find((x) => x.symbol === hover)} at={places[hover]} now={last[hover]} trend={bySymbol[hover]?.trend} seen={bySymbol[hover]?.signalSeen} lineNames={anyAverage ? bySymbol[hover]?.lines : null} view={zoom.view} />
        )}
      </svg>
      {!open.length && <p className="group__hint" style={{ textAlign: 'center' }}>No open positions: they appear here when the bot buys something or you open one.</p>}
    </div>
  )
}
