/**
 * Dashboard parts of the display plugin, found by client/src/pluginUi.js: the part that applies the choices to the
 * whole page (place 'app', ApplyDisplay.jsx), its Settings dialog on the Plugins tab and its recap line.
 */
import { useSharedLocal } from '../../../../client/src/hooks.js'
import { dateTime, money } from '../../../../client/src/format.js'
import ApplyDisplay from './ApplyDisplay.jsx'
import { CLOCKS, DEFAULT_PREFS, NUMBERS, PREFS_KEY, SIZES, normalizePrefs, recapText } from './prefs.js'

const field = { display: 'grid', gap: 4, maxWidth: 260 }

function Settings() {
  const [raw, setRaw] = useSharedLocal(PREFS_KEY, '{}')
  const prefs = normalizePrefs(raw)
  const save = (patch) => setRaw(JSON.stringify({ ...prefs, ...patch }))
  return (
    <>
      <h3 className="group__title">How the dashboard looks</h3>
      <p className="group__hint">Kept in this browser, applied at once. The light, dark and warm themes stay in the top bar.</p>
      <label className="field" style={field}>
        <span>Text size</span>
        <select value={prefs.textSize} onChange={(e) => save({ textSize: Number(e.target.value) })}>
          {SIZES.map((n) => <option key={n} value={n}>{n}%{n === 100 ? ' (as it comes)' : ''}</option>)}
        </select>
      </label>
      <label className="check"><input type="checkbox" checked={prefs.compact} onChange={(e) => save({ compact: e.target.checked })} /> Compact rows (more rows fit in tables and the assets list)</label>
      <label className="field" style={field}>
        <span>Numbers</span>
        <select value={prefs.numbers} onChange={(e) => save({ numbers: e.target.value })}>
          {NUMBERS.map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}
        </select>
      </label>
      <label className="field" style={field}>
        <span>Clock</span>
        <select value={prefs.clock} onChange={(e) => save({ clock: e.target.value })}>
          {CLOCKS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </label>
      <p className="group__hint">Now: {money(1234.56)} · {dateTime(Date.now())}</p>
      <button type="button" className="btn btn--small" onClick={() => setRaw(JSON.stringify(DEFAULT_PREFS))}>Back to default</button>
    </>
  )
}

const recap = () => {
  let raw = '{}'
  try { raw = localStorage.getItem(PREFS_KEY) || '{}' } catch { /* private mode */ }
  return recapText(raw)
}

export default { panels: { app: ApplyDisplay }, settings: Settings, recap }
