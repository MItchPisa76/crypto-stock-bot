import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { localNumber } from '../../../../client/src/format.js'
import { niceTicks, useWidth } from '../../../../client/src/components/Charts.jsx'
import { usePluginColors } from '../../../../client/src/usePluginColors.js'
import { COLORS } from './colors.js'
import { PART_STYLES, axisLabels, inWindow, pctText, slotText, valueRange, verdictTone, windowText } from './shape.js'

const L = 8
const R = 64 // room for the value labels on the right
const CURVE_H = 170 // the cumulative curves
const GAP = 22
const BARS_H = 120 // the per-slot bars
const AXIS_H = 44 // slot labels + the window strips
const H = 10 + CURVE_H + GAP + BARS_H + AXIS_H
const KIND_WORDS = { hour: 'hour of the day', week: 'hour of the week', monthDay: 'trading day of the month', month: 'month of the year' }
const day = (t) => (t ? new Date(t).toISOString().slice(0, 10) : '?')
const line = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')

/**
 * The Bias view of one asset (bias-study plugin, in the chart switch): per slot of the chosen kind, the average
 * change as green / red bars (faded = unstable), the cumulative curve of the whole history and of each
 * sub-period, the bias strategy's window and the best window, then the walk-forward verdict.
 * It asks GET /api/bias only while it is shown (and again when the asset or the choice changes).
 */
export default function BiasChart({ symbol, choice }) {
  const [data, setData] = useState(null) // the answer, or { error }
  const [pick, setPick] = useState(null) // the slot pointed at or tapped
  const [ref, w] = useWidth()
  useEffect(() => {
    let live = true
    setData(null)
    setPick(null)
    const q = new URLSearchParams({ id: symbol, kind: choice.kind, parts: choice.parts })
    api.get(`/api/bias?${q}`).then((d) => live && setData(d)).catch((e) => live && setData({ error: e.message }))
    return () => { live = false }
  }, [symbol, choice.kind, choice.parts])
  const colors = usePluginColors('bias-study', COLORS)

  if (!data) return <div className="bias" style={colors} ref={ref}><p className="group__hint" role="status">Studying the history of {symbol} by {KIND_WORDS[choice.kind]}… (this takes a few seconds the first time)</p></div>
  if (data.error) return <div className="bias" style={colors} ref={ref}><p className="calnote calnote--error" role="alert">The bias study could not run: {data.error}</p></div>

  const { study, suggested, walk, strategy } = data
  const slots = study.slots
  const n = slots.length
  const plotW = Math.max(120, w - L - R)
  const bw = plotW / n
  const xMid = (i) => L + (i + 0.5) * bw
  // cumulative curves: start at 0 before the first slot
  const curves = [slots.map((s) => s.cumulative), ...study.parts.map((p) => p.slots.map((s) => s.cumulative))]
  const cr = valueRange(curves.flat())
  const cy = (v) => 10 + (1 - (v - cr.lo) / (cr.hi - cr.lo)) * CURVE_H
  const curvePts = (vals) => [[L, cy(0)], ...vals.map((v, i) => [L + (i + 1) * bw, cy(v)])]
  const br = valueRange(slots.map((s) => s.mean))
  const barTop = 10 + CURVE_H + GAP
  const by = (v) => barTop + (1 - (v - br.lo) / (br.hi - br.lo)) * BARS_H
  const axisY = barTop + BARS_H
  const narrow = w < 560
  const ticks = axisLabels(study.kind, slots.map((s) => s.slot), narrow)
  const indexOf = new Map(slots.map((s, i) => [s.slot, i]))
  const sw = strategy?.window?.kind === study.kind ? strategy.window : null
  const strip = (win, row, cls) => slots.map((s, i) => (inWindow(s.slot, win)
    ? <rect key={`${cls}${s.slot}`} className={cls} x={L + i * bw} y={axisY + 22 + row * 9} width={bw + 0.5} height={6} /> : null))

  return (
    <div className="bias" style={colors} ref={ref}>
      <div className="bias__head">
        <strong>Average change by {KIND_WORDS[study.kind]}</strong>
        <span className="group__hint"> {study.tz} time, {data.timeframe} candles, {day(study.from)} to {day(study.to)}, {localNumber(study.observations, undefined, 'en-US')} observations</span>
      </div>
      <svg className="bias__svg" width={w} height={H} role="img" aria-label={`Bias of ${symbol} by ${KIND_WORDS[study.kind]}`} onPointerLeave={() => setPick(null)}>
        {/* the strategy's window, shaded over both charts */}
        {sw && slots.map((s, i) => (inWindow(s.slot, sw) ? <rect key={`w${s.slot}`} className="bias__window" x={L + i * bw} y={10} width={bw + 0.5} height={axisY - 10} /> : null))}
        {niceTicks(cr.lo, cr.hi, 4).map((v) => (
          <g key={`c${v}`}>
            <line className="bias__grid" x1={L} x2={L + plotW} y1={cy(v)} y2={cy(v)} />
            <text className="bias__tick" x={L + plotW + 6} y={cy(v) + 4}>{pctText(v, Math.abs(v) < 0.1 ? 3 : 2)}</text>
          </g>
        ))}
        <line className="bias__zero" x1={L} x2={L + plotW} y1={cy(0)} y2={cy(0)} />
        {study.parts.map((p, k) => (
          <path key={`p${k}`} d={line(curvePts(curves[k + 1]))} fill="none" style={{ stroke: PART_STYLES[k].color }} strokeDasharray={PART_STYLES[k].dash} strokeWidth="1.6" />
        ))}
        <path d={line(curvePts(curves[0]))} fill="none" className="bias__curve" />
        {/* per-slot bars */}
        {niceTicks(br.lo, br.hi, 3).map((v) => (
          <text key={`b${v}`} className="bias__tick" x={L + plotW + 6} y={by(v) + 4}>{pctText(v, Math.abs(v) < 0.1 ? 3 : 2)}</text>
        ))}
        <line className="bias__zero" x1={L} x2={L + plotW} y1={by(0)} y2={by(0)} />
        {slots.map((s, i) => {
          const v = s.mean ?? 0
          const y0 = by(Math.max(0, v))
          const hgt = Math.max(1, Math.abs(by(v) - by(0)))
          return <rect key={s.slot} className={`bias__bar ${v >= 0 ? 'bias__bar--up' : 'bias__bar--down'}${s.unstable ? ' bias__bar--unstable' : ''}${pick === i ? ' bias__bar--pick' : ''}`} x={L + i * bw + Math.min(1, bw * 0.15)} y={y0} width={Math.max(1, bw - Math.min(2, bw * 0.3))} height={hgt} />
        })}
        {ticks.map((t) => (
          <text key={`x${t.slot}`} className="bias__tick" x={xMid(indexOf.get(t.slot))} y={axisY + 14} textAnchor="middle">{t.text}</text>
        ))}
        {sw && strip(sw, 0, 'bias__strip bias__strip--strategy')}
        {suggested && strip(suggested, 1, 'bias__strip bias__strip--best')}
        {/* hit areas: point (or tap) a slot for its numbers */}
        {slots.map((s, i) => (
          <rect key={`h${s.slot}`} className="bias__hit" x={L + i * bw} y={10} width={bw} height={axisY - 10} onPointerEnter={() => setPick(i)} onClick={() => setPick(i)} />
        ))}
      </svg>
      <p className="bias__pick" aria-live="polite">{pick !== null ? slotText(study, pick) : 'Point at a slot (or tap it) for its numbers.'}</p>
      <ul className="bias__legend">
        <li><span className="bias__sw bias__sw--curve" /> whole history</li>
        {study.parts.map((p, k) => (
          <li key={k}><span className="bias__sw" style={{ borderTopColor: PART_STYLES[k].color }} /> part {k + 1} ({day(p.from)} to {day(p.to)})</li>
        ))}
        <li><span className="bias__sw bias__sw--bars" /> average per slot, faded = unstable</li>
        {sw && <li><span className="bias__sw bias__sw--strategy" /> bias strategy's window</li>}
        {suggested && <li><span className="bias__sw bias__sw--best" /> best window on this history</li>}
      </ul>
      <div className="bias__facts">
        <p>
          <strong>Do the sub-periods agree?</strong> Correlation {study.correlation === null ? '—' : study.correlation.toFixed(2)} (1 = same shape, 0 = unrelated, below 0 = opposite);{' '}
          {study.sameSign} of {n} slots keep the same sign in every part; {study.unstable} are unstable (fewer than {study.minObs} observations, or the sign changes).
        </p>
        <p>
          <strong>Bias strategy:</strong>{' '}
          {strategy?.window ? `${windowText(strategy.window)} (${KIND_WORDS[strategy.window.kind]})${strategy.inUse ? ', in use on this asset.' : `, not in use: this asset trades with ${strategy.name}.`}` : 'switch on the strategy-bias plugin to trade a window.'}
          {strategy?.window && !sw && ' Pick its slot kind above to see the window on the chart.'}
        </p>
        <p><strong>Best window on this history:</strong> {suggested ? `${windowText(suggested)}, ${pctText(suggested.total)} on average each time` : 'none moves the way this asset may trade'}{data.direction !== 'long' ? ` (this asset may go ${data.direction === 'both' ? 'long or short' : 'short'})` : ''}. Chosen on all of the history, so it looks better than it will be: the test below is the honest one.</p>
      </div>
      {walk && (
        <div className="bias__walk">
          <p>
            <span className={`bias__verdict bias__verdict--${verdictTone(walk.verdict)}`}>{walk.verdict}</span>{' '}
            {walk.text}
          </p>
          <p className="group__hint">
            Walk-forward: the window is chosen on each training period and traded only on the period after it, with fees and slippage.
            {' '}{walk.trades} trades, {pctText(walk.avgTradePct)} a trade before costs, {pctText(walk.avgNetTradePct)} after; one round trip costs {pctText(walk.costPct)}.
          </p>
          {walk.warnings.map((m) => <p key={m} className="calnote">{m}</p>)}
          <details>
            <summary>Each unseen period</summary>
            <div className="bias__tablewrap">
              <table className="bias__table">
                <thead><tr><th>Period</th><th>Window</th><th>Trades</th><th>Return</th></tr></thead>
                <tbody>
                  {walk.tests.map((t) => (
                    <tr key={t.from}><td>{day(t.from)} to {day(t.to)}</td><td>{t.window ? `${t.side} ${t.window}` : 'none'}</td><td>{t.trades}</td><td className={t.returnPct >= 0 ? 'gain' : 'loss'}>{pctText(t.returnPct, 2)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
      {[...(data.warnings || []), ...(data.notes || [])].map((m) => <p key={m} className="group__hint">{m}</p>)}
    </div>
  )
}
