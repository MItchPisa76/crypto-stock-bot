/**
 * The candle chart of the chart-candles plugin. Its base is a copy of the chart-line plugin's PriceChart (plugins
 * never import each other): graph paper, the open position's entry / stop / target, the moving stop, trade markers
 * and the hover card. On top of that, each with its own on/off button (prefs.js): red / green candles, Bollinger
 * bands, a trend channel, EMA 20 / 50, MACD (else RSI) in the lower strip, and volume bars.
 * The price scale (zoom.js): auto zoom fits it to the candles; the wheel or a drag on the price axis, or the
 * + / − / Fit buttons, zoom and move it; prices past the edge get an arrow tag at the edge.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { price as fmtPrice, clock, dateTime } from '../../../../client/src/format.js'
import { activeStop, stopMoves, stopSteps, stopKindName } from '../../../../client/src/stops.js'
import { niceTicks, useWidth } from '../../../../client/src/components/Charts.jsx'
import { bollinger, ema, macd, trendChannel, trendWord } from './indicators.js'
import { NO_ZOOM, fitRange, isFitted, offScale, panBy, scaleValues, viewRange, zoomBy } from './zoom.js'
import { usePluginColors } from '../../../../client/src/usePluginColors.js'
import { COLORS } from './colors.js'
import TrailingMark from '../../../../client/src/components/charts/TrailingMark.jsx'
import { trailingIndex, trailingOf, trailingText } from '../../../../client/src/trailing.js'

/** Axis labels with as many decimals as the tick step needs (copied from chart-line). */
const axisFmt = (ticks) => {
  const dec = ticks.step >= 1 ? 0 : Math.min(6, Math.ceil(-Math.log10(ticks.step)))
  return (v) => Number(v).toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec })
}

/** A line through one value per point (null = a gap). */
function linePath(values, x, y) {
  let d = ''
  let pen = false
  values.forEach((v, i) => {
    if (v === null || v === undefined) { pen = false; return }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `
    pen = true
  })
  return d
}

/** The moving stop as a step path (copied from chart-line). */
function stepPath(values, x, y) {
  let d = ''
  values.forEach((v, i) => {
    if (v === null) return
    d += d ? ` H${x(i)} V${y(v)}` : `M${x(i)} ${y(v)}`
  })
  return d
}

/** The area between the Bollinger bands. */
function bandArea(bands, x, y) {
  const pts = bands.map((b, i) => (b ? i : null)).filter((i) => i !== null)
  if (pts.length < 2) return ''
  const up = pts.map((i) => `${x(i).toFixed(1)} ${y(bands[i].upper).toFixed(1)}`)
  const down = pts.slice().reverse().map((i) => `${x(i).toFixed(1)} ${y(bands[i].lower).toFixed(1)}`)
  return `M${up.join(' L')} L${down.join(' L')} Z`
}

const label = { fontWeight: 600, stroke: 'var(--panel)', strokeWidth: 4, paintOrder: 'stroke' }

export function CandleChart({ data, position, markers, symbolKey, tools, autoZoom = true, stopLine = false }) {
  const [ref, w] = useWidth()
  const [hover, setHover] = useState(null)
  // the user's zoom and pan on top of the fitted scale; back to fitted for another asset or another fit
  const [view, setView] = useState(NO_ZOOM)
  useEffect(() => setView(NO_ZOOM), [symbolKey, autoZoom])
  const svgRef = useRef(null)
  const drag = useRef(null)
  const H = 330
  const LOW_H = 84
  const GAP = 20
  const L = 8
  const R = 78
  const T = 14
  const B = 26
  const plotW = w - L - R
  const plotH = H - T - B
  const n = data.length

  const closes = useMemo(() => data.map((d) => d.price), [data])
  const bands = useMemo(() => (tools.bollinger ? bollinger(closes, 20, 2) : null), [closes, tools.bollinger])
  const ema20 = useMemo(() => (tools.ema ? ema(closes, 20) : null), [closes, tools.ema])
  const ema50 = useMemo(() => (tools.ema ? ema(closes, 50) : null), [closes, tools.ema])
  const mac = useMemo(() => (tools.macd ? macd(closes) : null), [closes, tools.macd])
  const channel = useMemo(() => (tools.channel ? trendChannel(closes, 50) : null), [closes, tools.channel])
  const steps = useMemo(() => (stopLine && position && stopMoves(position) ? stopSteps(data, position) : null), [stopLine, position, data])
  const nowStop = steps ? activeStop(position) : null
  const hasVolume = tools.volume && data.some((d) => d.volume > 0)

  // the fitted range: the candles only with auto zoom, else everything drawn (zoom.js)
  const fit = useMemo(() => {
    if (n < 2) return null
    const vals = []
    data.forEach((d, i) => {
      if (bands?.[i]) vals.push(bands[i].upper, bands[i].lower)
      if (ema20?.[i] != null) vals.push(ema20[i])
      if (ema50?.[i] != null) vals.push(ema50[i])
    })
    if (channel) for (const i of [channel.from, channel.to]) vals.push(channel.a + channel.b * i + channel.width, channel.a + channel.b * i - channel.width)
    if (position) {
      vals.push(position.entry)
      if (position.stop) vals.push(position.stop)
      if (position.takeProfit) vals.push(position.takeProfit)
      if (steps) for (const v of steps) if (v !== null) vals.push(v)
    }
    return fitRange(scaleValues({ data, useHighLow: tools.candles, extras: vals, autoZoom }))
  }, [data, position, n, steps, tools.candles, bands, ema20, ema50, channel, autoZoom])
  const calc = viewRange(fit, view)

  // wheel over the price axis zooms (a listener that may stop the page from scrolling, so not React's onWheel)
  const axisFrom = w - 78
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return undefined
    const onWheel = (e) => {
      const rect = svg.getBoundingClientRect()
      if (e.clientX - rect.left < axisFrom || e.clientY - rect.top > H) return
      e.preventDefault()
      setView((v) => zoomBy(v, e.deltaY < 0 ? 1.15 : 1 / 1.15))
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [axisFrom, fit])

  if (!calc) return <div className="chart__empty">Waiting for the first candles to arrive.</div>

  const step = plotW / n
  const x = (i) => L + step * (i + 0.5)
  const y = (v) => T + (1 - (v - calc.min) / (calc.max - calc.min)) * plotH
  const ticks = niceTicks(calc.min, calc.max, 5)
  const fmtTick = axisFmt(ticks)
  const span = data[n - 1].time - data[0].time
  const timeLabel = (t) => (span > 36 * 3600e3 ? dateTime(t) : clock(t))
  const xTicks = (w < 520 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map((f) => Math.round(f * (n - 1)))
  const bodyW = Math.max(1, step * 0.62)

  // volume: bars in the bottom fifth of the price area
  const maxVol = hasVolume ? Math.max(...data.map((d) => d.volume || 0)) : 0
  const volH = plotH * 0.2

  // lower strip: MACD (symmetric around zero) or RSI 0-100
  const top = H + GAP
  const macVals = mac ? mac.filter(Boolean).flatMap((m) => [m.macd, m.signal, m.hist]) : []
  const macMax = Math.max(1e-12, ...macVals.map(Math.abs))
  const ym = (v) => top + LOW_H / 2 - (v / macMax) * (LOW_H / 2 - 6)
  const yr = (v) => top + (1 - v / 100) * (LOW_H - 8) + 4

  // where the open position's trailing stop started (client/src/trailing.js), -1 = before the first candle shown
  const trail = trailingOf(position)
  const trailAt = trail ? trailingIndex(data.map((d) => d.time), trail.since) : -1

  const idxOf = (time) => {
    let best = -1
    let bd = Infinity
    data.forEach((d, i) => { const dd = Math.abs(d.time - time); if (dd < bd) { bd = dd; best = i } })
    return bd <= Math.max(span / n, 1) * 1.5 ? best : -1
  }
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const i = Math.floor((e.clientX - rect.left - L) / step)
    setHover(Math.min(n - 1, Math.max(0, i)))
  }
  const h = hover !== null ? data[hover] : null

  // drag the price axis up or down to move the scale; double-click it to fit again
  const onAxisDown = (e) => {
    drag.current = { y0: e.clientY, view0: view }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onAxisMove = (e) => {
    if (!drag.current) return
    e.stopPropagation()
    setView(panBy(drag.current.view0, (e.clientY - drag.current.y0) / plotH))
  }
  const onAxisUp = () => { drag.current = null }
  // the position's levels; one past the edge gets an arrow tag at that edge instead of its line, stacked one under
  // the other (above: under the trend text; below: from the bottom up)
  const levels = position
    ? [
      [position.entry, 'In', 'var(--ink-2)', ''],
      [position.stop, steps ? 'First stop' : 'Stop', 'var(--loss)', steps ? '2 5' : '5 4'],
      [position.takeProfit, 'Target', 'var(--gain)', '5 4'],
      ...(steps && nowStop ? [[nowStop.price, stopKindName(nowStop.kind, position.short), 'var(--loss)', null]] : []),
    ].filter(([v]) => v)
    : []
  const edgeY = {}
  let above = T + (channel ? 32 : 14)
  let below = T + plotH - 6
  for (const [v, name] of levels) {
    const side = offScale(v, calc)
    if (side === 'above') { edgeY[name] = above; above += 16 }
    if (side === 'below') { edgeY[name] = below; below -= 16 }
  }
  const clipId = `cc-plot-${String(symbolKey).replace(/[^\w-]/g, '_')}`
  const edgeTag = (v) => `${offScale(v, calc) === 'above' ? '↑' : '↓'} `
  const lastMac = mac ? mac[n - 1] : null

  const colors = usePluginColors('chart-candles', COLORS)
  return (
    <div className="chart candles__wrap" ref={ref} style={colors}>
      <div className="candles__zoom" role="group" aria-label="Price scale">
        <button type="button" title="Zoom in on the prices" aria-label="Zoom in" onClick={() => setView((v) => zoomBy(v, 1.5))}>+</button>
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => setView((v) => zoomBy(v, 1 / 1.5))}>−</button>
        {!isFitted(view) && <button type="button" title={autoZoom ? 'Fit the scale to the candles again' : 'Fit the scale to everything again'} onClick={() => setView(NO_ZOOM)}>Fit</button>}
      </div>
      <svg
        ref={svgRef}
        width={w}
        height={H + GAP + LOW_H + 6}
        role="img"
        aria-label={`Candle chart for ${symbolKey}${channel ? `, trend ${trendWord(channel.slopePct)}` : ''}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <pattern id="gc-minor" width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M16 0H0V16" fill="none" style={{ stroke: 'var(--grid)' }} strokeWidth="1" />
          </pattern>
          <pattern id="gc-major" width="80" height="80" patternUnits="userSpaceOnUse">
            <path d="M80 0H0V80" fill="none" style={{ stroke: 'var(--grid-major)' }} strokeWidth="1" />
          </pattern>
          <clipPath id={clipId}><rect x={L} y={T} width={plotW} height={plotH} /></clipPath>
        </defs>
        <rect x={L} y={T} width={plotW} height={plotH} fill="url(#gc-minor)" />
        <rect x={L} y={T} width={plotW} height={plotH} fill="url(#gc-major)" />
        <rect x={L} y={top} width={plotW} height={LOW_H} fill="url(#gc-minor)" />

        {ticks.map((t) => <text key={t} x={w - R + 8} y={y(t) + 4}>{fmtTick(t)}</text>)}
        {xTicks.map((i, k) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={k === 0 ? 'start' : k === xTicks.length - 1 ? 'end' : 'middle'}>{timeLabel(data[i].time)}</text>
        ))}

        {hasVolume && (
          <g className="candles__volume">
            {data.map((d, i) => {
              if (!(d.volume > 0)) return null
              const hh = (d.volume / maxVol) * volH
              return <rect key={i} x={x(i) - bodyW / 2} y={T + plotH - hh} width={bodyW} height={hh} className={d.price >= (d.open ?? d.price) ? 'candles__vol--up' : 'candles__vol--down'} />
            })}
          </g>
        )}

        <g clipPath={`url(#${clipId})`}>
        {bands && (
          <g className="candles__bands" pointerEvents="none">
            <path d={bandArea(bands, x, y)} className="candles__bandfill" />
            <path d={linePath(bands.map((b) => b?.upper ?? null), x, y)} className="candles__band" />
            <path d={linePath(bands.map((b) => b?.lower ?? null), x, y)} className="candles__band" />
            <path d={linePath(bands.map((b) => b?.mid ?? null), x, y)} className="candles__band candles__band--mid" />
          </g>
        )}

        {channel && (
          <g className="candles__channel" pointerEvents="none">
            {[0, 1, -1].map((k) => (
              <line key={k} x1={x(channel.from)} x2={x(channel.to)}
                y1={y(channel.a + channel.b * channel.from + k * channel.width)} y2={y(channel.a + channel.b * channel.to + k * channel.width)}
                className={k ? 'candles__channel--edge' : 'candles__channel--mid'} />
            ))}
            <text x={L + 8} y={T + 14} className="candles__channeltext" style={label}>
              Trend {trendWord(channel.slopePct)}: {channel.slopePct >= 0 ? '+' : ''}{channel.slopePct.toFixed(3)}% a candle (last {channel.to - channel.from + 1} candles)
            </text>
          </g>
        )}

        <g key={symbolKey}>
          {tools.candles
            ? data.map((d, i) => {
              const open = d.open ?? d.price
              const up = d.price >= open
              const top2 = y(Math.max(open, d.price))
              const bottom = y(Math.min(open, d.price))
              return (
                <g key={i} className={up ? 'candles__up' : 'candles__down'}>
                  <line x1={x(i)} x2={x(i)} y1={y(d.high ?? Math.max(open, d.price))} y2={y(d.low ?? Math.min(open, d.price))} />
                  <rect x={x(i) - bodyW / 2} y={top2} width={bodyW} height={Math.max(1, bottom - top2)} />
                </g>
              )
            })
            : <path d={linePath(closes, x, y)} style={{ stroke: 'var(--price)', fill: 'none' }} strokeWidth="2" />}
          {ema20 && <path d={linePath(ema20, x, y)} className="candles__ema20" />}
          {ema50 && <path d={linePath(ema50, x, y)} className="candles__ema50" />}
        </g>

        {position && (
          <g>
            {levels.filter(([, , , dash]) => dash !== null).map(([v, name, color, dash]) => (offScale(v, calc)
              ? <text key={name} x={L + 8} y={edgeY[name]} style={{ fill: color, ...label }}>{edgeTag(v)}{name} {fmtPrice(v)}</text>
              : (
                <g key={name}>
                  <line x1={L} x2={w - R} y1={y(v)} y2={y(v)} style={{ stroke: color }} strokeWidth="1.3" strokeDasharray={dash} />
                  <text x={L + 8} y={y(v) - 5} style={{ fill: color, ...label }}>{name} {fmtPrice(v)}</text>
                </g>
              )))}
          </g>
        )}
        {steps && nowStop && (
          <g>
            <path d={stepPath(steps, x, y)} style={{ stroke: 'var(--loss)', fill: 'none' }} strokeWidth="2" />
            <text x={offScale(nowStop.price, calc) ? L + 8 : w - R - 8} y={offScale(nowStop.price, calc) ? edgeY[stopKindName(nowStop.kind, position.short)] : y(nowStop.price) - 5} textAnchor={offScale(nowStop.price, calc) ? 'start' : 'end'} style={{ fill: 'var(--loss)', ...label }}>{offScale(nowStop.price, calc) ? edgeTag(nowStop.price) : ''}{stopKindName(nowStop.kind, position.short)} {fmtPrice(nowStop.price)}</text>
          </g>
        )}

        {tools.trailing && trail && trailAt >= 0 && (
          <TrailingMark x={x(trailAt)} y={y(data[trailAt].price)} top={T} bottom={T + plotH} title={trailingText(position)} />
        )}

        {markers.map((m, k) => {
          const i = idxOf(m.time)
          if (i < 0) return null
          const cx = x(i)
          const cy = y(m.price)
          const entry = m.side === 'buy'
          const up = entry !== !!m.short
          const color = entry ? 'var(--gain)' : m.pnl >= 0 ? 'var(--gain)' : 'var(--loss)'
          const d = up ? `M${cx} ${cy - 3} l7 12 h-14 z` : `M${cx} ${cy + 3} l7 -12 h-14 z`
          const what = m.short ? (entry ? 'Sold short' : 'Bought back') : entry ? 'Bought' : 'Sold'
          return <path key={k} d={d} style={{ fill: color, stroke: 'var(--panel)' }} strokeWidth="1.5"><title>{what} at {fmtPrice(m.price)}</title></path>
        })}
        </g>

        <rect x={w - R} y={T} width={R} height={plotH} className="candles__axis"
          onPointerDown={onAxisDown} onPointerMove={onAxisMove} onPointerUp={onAxisUp} onPointerCancel={onAxisUp}
          onDoubleClick={() => setView(NO_ZOOM)}>
          <title>Wheel to zoom the prices, drag to move them, double-click to fit</title>
        </rect>

        {mac ? (
          <g>
            <line x1={L} x2={w - R} y1={ym(0)} y2={ym(0)} style={{ stroke: 'var(--ink-3)' }} strokeDasharray="3 4" opacity="0.6" />
            {mac.map((m, i) => {
              if (!m) return null
              const y0 = ym(0)
              const y1 = ym(m.hist)
              return <rect key={i} x={x(i) - bodyW / 2} y={Math.min(y0, y1)} width={bodyW} height={Math.max(0.5, Math.abs(y1 - y0))} className={m.hist >= 0 ? 'candles__vol--up' : 'candles__vol--down'} />
            })}
            <path d={linePath(mac.map((m) => m?.macd ?? null), x, ym)} className="candles__macd" />
            <path d={linePath(mac.map((m) => m?.signal ?? null), x, ym)} className="candles__signal" />
            <text x={L + 4} y={top + 13}>
              MACD {(h && mac[hover] ? mac[hover] : lastMac) ? `${(h && mac[hover] ? mac[hover] : lastMac).hist >= 0 ? 'above' : 'below'} its signal` : '(needs 34 candles)'}
            </text>
          </g>
        ) : (
          <g>
            <line x1={L} x2={w - R} y1={yr(70)} y2={yr(70)} style={{ stroke: 'var(--loss)' }} strokeDasharray="3 4" opacity="0.6" />
            <line x1={L} x2={w - R} y1={yr(30)} y2={yr(30)} style={{ stroke: 'var(--gain)' }} strokeDasharray="3 4" opacity="0.6" />
            <path d={linePath(data.map((d) => d.rsi ?? null), x, yr)} fill="none" style={{ stroke: 'var(--ink-2)' }} strokeWidth="1.6" />
            <text x={w - R + 8} y={yr(70) + 4}>70</text>
            <text x={w - R + 8} y={yr(30) + 4}>30</text>
            <text x={L + 4} y={top + 13}>RSI {h?.rsi != null ? h.rsi.toFixed(0) : data[n - 1].rsi != null ? data[n - 1].rsi.toFixed(0) : ''}</text>
          </g>
        )}

        {h && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={top + LOW_H} style={{ stroke: 'var(--ink-3)' }} strokeDasharray="2 3" />
            {(() => {
              const rows = [
                [`Open ${fmtPrice(h.open ?? h.price)}  Close ${fmtPrice(h.price)}`, 'var(--ink)'],
                [`High ${fmtPrice(h.high ?? h.price)}  Low ${fmtPrice(h.low ?? h.price)}`, 'var(--ink-2)'],
              ]
              if (bands?.[hover]) rows.push([`Bands ${fmtPrice(bands[hover].lower)} – ${fmtPrice(bands[hover].upper)}`, 'var(--warn)'])
              if (ema20?.[hover] != null) rows.push([`EMA 20 ${fmtPrice(ema20[hover])}${ema50?.[hover] != null ? `  50 ${fmtPrice(ema50[hover])}` : ''}`, 'var(--fast)'])
              if (h.volume > 0 && tools.volume) rows.push([`Volume ${Number(h.volume).toLocaleString(undefined, { maximumFractionDigits: 2 })}`, 'var(--ink-2)'])
              const bw = 210
              const bh = 26 + rows.length * 16
              const bx = Math.min(Math.max(x(hover) + 12, L), w - R - bw - 8)
              return (
                <g transform={`translate(${bx} ${T + 6})`}>
                  <rect width={bw} height={bh} rx="8" style={{ fill: 'var(--panel)', stroke: 'var(--rule)' }} />
                  <text x="10" y="18" style={{ fill: 'var(--ink-2)' }}>{dateTime(h.time)}</text>
                  {rows.map(([t, c], k) => <text key={k} x="10" y={36 + k * 16} style={{ fill: c, fontWeight: k === 0 ? 700 : 400 }}>{t}</text>)}
                </g>
              )
            })()}
          </g>
        )}
      </svg>
    </div>
  )
}
