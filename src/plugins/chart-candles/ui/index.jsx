/**
 * Dashboard parts of the chart-candles plugin, found by client/src/pluginUi.js: the Candles chart in the chart switch,
 * its on/off buttons in the row above it (the Legend), its Settings dialog on the Plugins tab and its recap line.
 * The choices are kept in this browser (prefs.js) and shared by all three at once (useSharedLocal).
 */
import { useSharedLocal } from '../../../../client/src/hooks.js'
import ChartSettings from '../../../../client/src/components/charts/ChartSettings.jsx'
import { CandleChart } from './CandleChart.jsx'
import { PREFS_KEY, TOOLS, normalizePrefs, toolsRecap } from './prefs.js'
import './candles.css'

function useTools() {
  const [raw, setRaw] = useSharedLocal(PREFS_KEY, '{}')
  const tools = normalizePrefs(raw)
  const toggle = (id) => setRaw(JSON.stringify({ ...tools, [id]: !tools[id] }))
  return [tools, toggle]
}

function Candles({ status, symbol, position, markers }) {
  const [tools] = useTools()
  return <CandleChart data={status.priceHistory} position={position} markers={markers} symbolKey={symbol} tools={tools} stopLine={!!status.stopDisplay?.chart} />
}

/** The tools' on/off buttons, in the row above the chart. */
function ToolButtons() {
  const [tools, toggle] = useTools()
  return (
    <div className="candles__tools" role="group" aria-label="Chart tools">
      {TOOLS.map((t) => (
        <button key={t.id} type="button" className={`candles__tool candles__tool--${t.id}`} aria-pressed={tools[t.id]} title={t.title} onClick={() => toggle(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

function Settings() {
  const [tools, toggle] = useTools()
  return <ChartSettings chartId="candles" label="Candles chart" tools={TOOLS} values={tools} onToggle={toggle} />
}

/** "Now:" line on the Plugins tab. */
const recap = () => {
  let raw = null
  try { raw = localStorage.getItem(PREFS_KEY) } catch { /* none */ }
  return toolsRecap(normalizePrefs(raw))
}

export default { charts: { candles: { Component: Candles, Legend: ToolButtons } }, settings: Settings, recap }
