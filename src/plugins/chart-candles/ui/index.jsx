/**
 * Dashboard parts of the chart-candles plugin, found by client/src/pluginUi.js: the Candles chart in the chart switch,
 * its on/off buttons and Auto zoom in the row above it (the Legend), its Settings dialog on the Plugins tab and its recap line.
 * The choices are kept in this browser (prefs.js) and shared by all three at once (useSharedLocal).
 */
import { useSharedLocal } from '../../../../client/src/hooks.js'
import ChartSettings from '../../../../client/src/components/charts/ChartSettings.jsx'
import { CandleChart } from './CandleChart.jsx'
import { AUTO_ZOOM, PREFS_KEY, TOOLS, autoZoomOf, normalizePrefs, toolsRecap } from './prefs.js'
import './candles.css'
import { usePluginColors } from '../../../../client/src/usePluginColors.js'
import { COLORS } from './colors.js'

function useTools() {
  const [raw, setRaw] = useSharedLocal(PREFS_KEY, '{}')
  // the tools plus autoZoom, saved together in one text
  const tools = { ...normalizePrefs(raw), autoZoom: autoZoomOf(raw) }
  const toggle = (id) => setRaw(JSON.stringify({ ...tools, [id]: !tools[id] }))
  return [tools, toggle]
}

function Candles({ status, symbol, position, markers }) {
  const [tools] = useTools()
  return <CandleChart data={status.priceHistory} position={position} markers={markers} symbolKey={symbol} tools={tools} autoZoom={tools.autoZoom} stopLine={!!status.stopDisplay?.chart} />
}

/** The tools' on/off buttons, in the row above the chart. */
function ToolButtons() {
  const [tools, toggle] = useTools()
  const colors = usePluginColors('chart-candles', COLORS)
  return (
    <div className="candles__tools" role="group" aria-label="Chart tools" style={colors}>
      {[...TOOLS, AUTO_ZOOM].map((t) => (
        <button key={t.id} type="button" className={`candles__tool candles__tool--${t.id}`} aria-pressed={tools[t.id]} title={t.title} onClick={() => toggle(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

function Settings() {
  const [tools, toggle] = useTools()
  return (
    <ChartSettings chartId="candles" label="Candles chart" tools={TOOLS} values={tools} onToggle={toggle}>
      <h3 className="group__title">Price scale</h3>
      <label className="check" style={{ alignItems: 'flex-start' }}>
        <input type="checkbox" checked={tools.autoZoom} onChange={() => toggle('autoZoom')} />
        <span><strong>{AUTO_ZOOM.label}</strong><br /><span className="group__hint">{AUTO_ZOOM.title}</span></span>
      </label>
      <p className="group__hint">To zoom by hand: the + and − buttons on the chart, the mouse wheel over the price axis, or drag the axis up and down; Fit (or a double-click on the axis) goes back.</p>
    </ChartSettings>
  )
}

/** "Now:" line on the Plugins tab. */
const recap = () => {
  let raw = null
  try { raw = localStorage.getItem(PREFS_KEY) } catch { /* none */ }
  return toolsRecap(normalizePrefs(raw), autoZoomOf(raw))
}

export default { colors: COLORS, charts: { candles: { Component: Candles, Legend: ToolButtons } }, settings: Settings, recap }
