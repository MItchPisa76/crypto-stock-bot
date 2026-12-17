/**
 * Dashboard parts of the asset-news plugin, found by client/src/pluginUi.js: the news strip at the top of the asset
 * view (place 'asset-top', AssetNews.jsx), its Settings dialog on the Plugins tab and its recap line.
 */
import { useSharedLocal } from '../../../../client/src/hooks.js'
import AssetNews from './AssetNews.jsx'
import { LIMITS, PREFS_KEY, normalizePrefs } from './pick.js'

function Settings() {
  const [raw, setRaw] = useSharedLocal(PREFS_KEY, '{}')
  const prefs = normalizePrefs(raw)
  const save = (patch) => setRaw(JSON.stringify({ ...prefs, ...patch }))
  return (
    <>
      <h3 className="group__title">News of the shown asset</h3>
      <p className="group__hint">
        At the top of the asset view: the latest headlines about that asset, with the score the news filter gives each one.
        The strip's Show / Hide button does the same as the first choice. Kept in this browser. Needs the news feed (News tab).
      </p>
      <label className="check"><input type="checkbox" checked={prefs.shown} onChange={(e) => save({ shown: e.target.checked })} /> Show the headlines</label>
      <label className="field" style={{ display: 'grid', gap: 4, maxWidth: 200, marginTop: 8 }}>
        <span>Headlines shown</span>
        <select value={prefs.limit} onChange={(e) => save({ limit: Number(e.target.value) })}>
          {LIMITS.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
    </>
  )
}

const recap = () => {
  let raw = '{}'
  try { raw = localStorage.getItem(PREFS_KEY) || '{}' } catch { /* private mode */ }
  const p = normalizePrefs(raw)
  return p.shown ? `Shown, ${p.limit} headlines` : 'Hidden (Show at the top of the asset view)'
}

export default { panels: { 'asset-top': AssetNews }, settings: Settings, recap }
