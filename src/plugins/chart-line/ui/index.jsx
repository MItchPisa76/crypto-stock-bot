/**
 * Dashboard parts of the chart-line plugin, found by client/src/pluginUi.js: the Line chart in the chart switch,
 * its legend (whose items switch the strategy lines and the RSI strip on and off), its Settings dialog on the
 * Plugins tab and its recap line. The choices are kept in this browser (prefs.js), shared at once (useSharedLocal).
 */
import { useSharedLocal } from '../../../../client/src/hooks.js'
import ChartSettings from '../../../../client/src/components/charts/ChartSettings.jsx'
import { PriceChart } from './PriceChart.jsx'
import { PREFS_KEY, TOOLS, normalizePrefs, toolsRecap } from './prefs.js'
import { usePluginColors } from '../../../../client/src/usePluginColors.js'
import { COLORS } from './colors.js'

function useTools() {
  const [raw, setRaw] = useSharedLocal(PREFS_KEY, '{}')
  const tools = normalizePrefs(raw)
  const toggle = (id) => setRaw(JSON.stringify({ ...tools, [id]: !tools[id] }))
  return [tools, toggle]
}

function LineChart({ status, symbol, position, markers, fastLabel, slowLabel }) {
  const [tools] = useTools()
  return (
    <PriceChart
      data={status.priceHistory} position={position} markers={markers} symbolKey={symbol}
      fastLabel={fastLabel} slowLabel={slowLabel} stopLine={!!status.stopDisplay?.chart} show={tools}
    />
  )
}

/** The legend: Price, then the strategy lines and the other tools as on/off buttons. */
function LineLegend({ fastLabel, slowLabel }) {
  const [tools, toggle] = useTools()
  const btn = (id, children) => (
    <button type="button" className="legend__toggle" aria-pressed={tools[id]} title={TOOLS.find((t) => t.id === id).title} onClick={() => toggle(id)}>{children}</button>
  )
  const colors = usePluginColors('chart-line', COLORS)
  return (
    <div className="legend" role="group" aria-label="Chart tools" style={colors}>
      <span><i style={{ background: 'var(--price)' }} />Price</span>
      {btn('lines', <><i style={{ background: 'var(--fast)' }} />{fastLabel} <i style={{ background: 'var(--slow)', marginLeft: 8 }} />{slowLabel}</>)}
      {btn('rsi', 'RSI')}
      {btn('markers', 'Buys and sells')}
    </div>
  )
}

function Settings() {
  const [tools, toggle] = useTools()
  return <ChartSettings chartId="line" label="Line chart" isDefault tools={TOOLS} values={tools} onToggle={toggle} />
}

const recap = () => {
  let raw = null
  try { raw = localStorage.getItem(PREFS_KEY) } catch { /* none */ }
  return toolsRecap(normalizePrefs(raw))
}

export default { colors: COLORS, charts: { line: { Component: LineChart, Legend: LineLegend } }, settings: Settings, recap }
