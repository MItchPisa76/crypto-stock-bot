// The Orbit's tool buttons: the strategy's two lines as average orbits, zoom (− / + / Fit) and Pause.
// Under the asset they sit in the chart switch row (the chart's Legend), like the line and candle charts' tools;
// in the Portfolio view, which has no such row, above the orbit.
import { AVERAGES, averageLabels } from './orbit.js'
import { zoomOf, zoomText, MAX_ZOOM, MIN_ZOOM } from './zoom.js'
import { zoomActions } from './useZoom.js'
import { useOrbitPrefs } from './usePrefs.js'
import { useToolState } from './toolState.js'

/** The buttons. `view` / `setView` = the zoom, `paused` / `setPaused` = the spin; `labels` from averageLabels. */
export function ToolButtons({ view, setView, paused, setPaused, labels }) {
  const { averages, setAverages, trailMark, setTrailMark } = useOrbitPrefs() // also in the plugin's Settings dialog (OrbitSettings.jsx)
  const z = zoomOf(view)
  const notFit = Math.abs(z - 1) > 0.001 // zoomed in or out
  const zoom = zoomActions(setView)
  return (
    <div className="orbit__bar">
      {AVERAGES.map(([key]) => (
        <button key={key} type="button" className="btn btn--small orbit__avgbtn" aria-pressed={averages[key]} onClick={() => setAverages({ ...averages, [key]: !averages[key] })}
          title={`Show the strategy's ${labels[key]} of each asset as its own orbit`}>
          <i className={`orbit__swatch orbit__swatch--${key}`} aria-hidden="true" />{labels[key]}
        </button>
      ))}
      <button type="button" className="btn btn--small" aria-pressed={trailMark} onClick={() => setTrailMark(!trailMark)}
        title="A dashed amber ring around a position whose trailing stop is on (its card says since when)">
        <i className="orbit__swatch orbit__swatch--trail" aria-hidden="true" />Trailing stop
      </button>
      <span className="orbit__zoom" role="group" aria-label="Zoom">
        <button type="button" className="btn btn--small" onClick={zoom.zoomOut} disabled={z <= MIN_ZOOM + 0.001} title="Zoom out" aria-label="Zoom out">−</button>
        <span className="orbit__zoomtext" title="Zoom: − goes down to 0.75×, 0.5× and 0.3× (round orbits); the mouse wheel over a position or an asset zooms in there, drag to move, double click to fit">{zoomText(view)}</span>
        <button type="button" className="btn btn--small" onClick={zoom.zoomIn} disabled={z >= MAX_ZOOM - 0.001} title="Zoom in" aria-label="Zoom in">+</button>
        <button type="button" className="btn btn--small" onClick={zoom.fit} disabled={!notFit} title="Show the whole orbit at 1×">Fit</button>
      </span>
      <button type="button" className="btn btn--small" onClick={() => setPaused(!paused)} aria-pressed={paused}>{paused ? 'Play' : 'Pause'}</button>
    </div>
  )
}

/** The chart switch row's part for the Orbit under the asset (its Legend): the same buttons, on the shared zoom and pause. */
export default function OrbitTools({ fastLabel, slowLabel }) {
  const tools = useToolState()
  return <ToolButtons {...tools} labels={averageLabels(fastLabel, slowLabel)} />
}
