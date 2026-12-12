/**
 * The orbit with its Short / Long / Both switch: the short orbit (one turn per candle), the long one (one turn per
 * the long period of the Settings dialog), or both side by side. The choice is shared with the dialog (usePrefs.js).
 */
import OrbitView from './Orbit.jsx'
import { PERIODS, candleTurn, longTurnText, orbitsFor } from './orbit.js'
import { useOrbitPrefs } from './usePrefs.js'

export default function Orbits(props) {
  const { period, setPeriod, longHours, mode, speed } = useOrbitPrefs()
  const candle = candleTurn(props.symbols || [], new Set((props.positions || []).map((p) => p.symbol)))
  const shortText = mode === 'candles' && candle ? `one turn per ${candle.timeframe} candle` : `one turn in ${speed.turnSeconds} s`
  const titles = { short: `Short period: ${shortText}`, long: `Long period: one turn per ${longTurnText(longHours)}` }
  const shown = orbitsFor(period)
  return (
    <div className="orbits">
      <div className="seg seg--small orbits__switch" role="radiogroup" aria-label="Orbit period">
        {PERIODS.map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={period === v} onClick={() => setPeriod(v)}>{label}</button>
        ))}
      </div>
      <div className={shown.length > 1 ? 'orbits__pair' : undefined}>
        {shown.map((p) => <OrbitView key={p} {...props} period={p} title={titles[p]} />)}
      </div>
    </div>
  )
}
