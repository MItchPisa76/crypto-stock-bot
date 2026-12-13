/**
 * Dashboard parts of the view-orbit plugin, found by client/src/pluginUi.js.
 * `panels['portfolio-chart']` = the Orbit in the Portfolio view's chart switch; it gets the status and the actions it may call.
 * `panels['open-position']` gets `draft`: what the Open a position form holds now.
 * `settings` = its Settings dialog on the Plugins tab (how to read it, Lightning, Trail, Speed); `recap` = the "Now:" line.
 */
import OrbitView from './Orbit.jsx'
import OpenPreview from './OpenPreview.jsx'
import OrbitSettings from './OrbitSettings.jsx'
import OrbitTools from './OrbitTools.jsx'
import { oneAsset, averageLabels, sharedLineLabels } from './orbit.js'
import { savedPrefs } from './usePrefs.js'
import { COLORS } from './colors.js'

/** In the Portfolio view: every open position and watched asset, tails on open positions only. A click on a position shows it in the chart.
 * The line buttons use the names all assets share, else Fast line / Slow line; a position's card names its own lines. */
function PortfolioOrbit({ status, selected, onSelect, onShowPosition, onShowInChart, onOpenPosition }) {
  return (
    <OrbitView
      positions={status.positions || []} symbols={status.symbols || []} selected={selected} onSelect={onSelect}
      onPosition={onShowInChart || onShowPosition} onNew={onOpenPosition} idleTails={false} refreshSeconds={status.refreshSeconds}
      labels={sharedLineLabels(status.symbols)} // the assets' line names when they all share them (each asset's own in its card)
    />
  )
}

/** In the chart switch: the orbit of the shown asset alone, to watch one trade. */
// Its tools (OrbitTools) are the chart's Legend: the dashboard puts them in the chart switch row, like the line and candle charts'.
function OrbitChart({ status, symbol, fastLabel, slowLabel, onShowPosition, onOpenPosition }) {
  const one = oneAsset(status, symbol)
  return (
    <OrbitView
      positions={one.positions} symbols={one.symbols} selected={symbol} onSelect={() => {}}
      onPosition={onShowPosition} onNew={onOpenPosition} sharedTools labels={averageLabels(fastLabel, slowLabel)} refreshSeconds={status.refreshSeconds}
    />
  )
}

/** "Now:" line on the Plugins tab. */
function recap() {
  const p = savedPrefs()
  const speed = p.mode === 'candles' ? 'one turn per candle' : p.mode === 'refresh' ? 'one step per refresh' : `one turn in ${p.speed.turnSeconds} s`
  const avg = [p.averages.fast && 'fast', p.averages.slow && 'slow'].filter(Boolean)
  return `${speed}, average orbits ${avg.length ? avg.join(' and ') : 'off'}, tail of watched assets ${p.trail.length ? `${p.trail.length}°` : 'off'}, lightning ${p.lightning.on ? 'on' : 'off'}`
}

export default { colors: COLORS, charts: { orbit: { Component: OrbitChart, Legend: OrbitTools } }, panels: { 'open-position': OpenPreview, 'portfolio-chart': PortfolioOrbit }, settings: OrbitSettings, recap }
