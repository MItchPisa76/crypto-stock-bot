/**
 * Dashboard parts of the view-orbit plugin, found by client/src/pluginUi.js.
 * `tabs.orbit` gets the dashboard's props (see pluginUi.js): the status and the actions it may call.
 * `panels['open-position']` gets `draft`: what the Open a position form holds now.
 */
import OrbitView from './Orbit.jsx'
import OpenPreview from './OpenPreview.jsx'

function OrbitTab({ status, selected, onSelect, onShowPosition, onOpenPosition }) {
  return (
    <OrbitView
      positions={status.positions || []} symbols={status.symbols || []} selected={selected} onSelect={onSelect}
      onPosition={onShowPosition} onNew={onOpenPosition}
    />
  )
}

export default { tabs: { orbit: OrbitTab }, panels: { 'open-position': OpenPreview } }
