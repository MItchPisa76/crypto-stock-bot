/**
 * Dashboard parts of the trade-cfd plugin, found by client/src/pluginUi.js: its Settings dialog and recap line.
 * The core form gets only { status, busy, onToast }, so the asset list comes from the status.
 */
import TradeCfd from './TradeCfd.jsx'
import { recap } from './recap.js'

const Settings = ({ status, busy, onToast }) => <TradeCfd symbols={status.symbols} busy={busy} onToast={onToast} />

export default { settings: Settings, recap }
