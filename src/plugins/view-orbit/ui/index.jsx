/**
 * Dashboard parts of the view-orbit plugin, found by client/src/pluginUi.js.
 * `tabs.orbit` gets the dashboard's props (see pluginUi.js): the status and the actions it may call.
 */
import OrbitView from './Orbit.jsx'

function OrbitTab({ status, selected, onSelect, onShowPosition, onOpenPosition }) {
  return (
    <OrbitView
      positions={status.positions || []} symbols={status.symbols || []} selected={selected} onSelect={onSelect}
      onPosition={onShowPosition} onNew={onOpenPosition}
    />
  )
}

export default { tabs: { orbit: OrbitTab } }
