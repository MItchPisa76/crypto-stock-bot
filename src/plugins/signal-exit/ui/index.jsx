/**
 * Dashboard parts of the signal-exit plugin, found by client/src/pluginUi.js:
 * `panels['open-position-fields']` = the "When a sell signal comes" choice on the Open a position form (sent as
 * `signalExit`), `settings` = its Settings dialog on the Plugins tab (the choice for the bot's positions and the
 * tighten distance), `recap` = the "Now:" line.
 */
import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { CHOICES, DEFAULTS, MAX_TIGHTEN } from '../settings.js'

/** The plugin's settings from the server (null until they arrive). */
function useSaved() {
  const [s, setS] = useState(null)
  useEffect(() => {
    let alive = true
    api.get('/api/settings').then((r) => { if (alive) setS(r.signalExit || { ...DEFAULTS }) }).catch(() => {})
    return () => { alive = false }
  }, [])
  return [s, setS]
}

const choiceText = (id, s) => {
  const c = CHOICES.find((x) => x.id === id) || CHOICES[0]
  return id === 'tighten' && s ? `${c.label} (${(s.tightenPct * 100).toFixed(1)}% from the price)` : c.label
}

const sentence = (t = '') => t.charAt(0).toUpperCase() + t.slice(1)

/** On the Open a position form: what a sell signal does to this position. Starts on the plugin's setting. */
function SellSignalField({ draft, values, onChange }) {
  const [s] = useSaved()
  const value = values.signalExit || s?.mode || 'sell'
  const word = draft.short ? 'buy (cover)' : 'sell'
  return (
    <label className="field" style={{ maxWidth: 420 }}>
      <span>When a {word} signal comes</span>
      <select value={value} onChange={(e) => onChange({ signalExit: e.target.value })}>
        {CHOICES.map((c) => <option key={c.id} value={c.id}>{choiceText(c.id, s)}</option>)}
      </select>
      <small className="group__hint">{sentence(CHOICES.find((c) => c.id === value)?.hint)}. Paper positions only.</small>
    </label>
  )
}

/** Settings dialog on the Plugins tab. */
function Settings({ busy, onToast }) {
  const [s, setS] = useSaved()
  if (!s) return null
  const save = async (patch, text) => {
    try {
      const r = await api.post('/api/settings', { signalExit: patch })
      setS(r.settings?.signalExit || s)
      onToast?.({ text })
    } catch (e) { onToast?.({ text: e.message, error: true }) }
  }
  return (
    <>
      <h3 className="group__title">When a sell signal comes</h3>
      <p className="group__hint">
        A strategy's sell signal closes a position at once, even above its stop-loss. Choose what it does instead for the
        bot's own paper positions; the Open a position form starts on this choice and can pick another for each position.
        The stop-loss, take-profit and trailing stop always stay. Real money always sells on the signal.
      </p>
      {CHOICES.map((c) => (
        <label key={c.id} className="check">
          <input type="radio" name="signal-exit-mode" checked={s.mode === c.id} disabled={busy}
            onChange={() => save({ mode: c.id }, `Sell signals: ${c.label.toLowerCase()}`)} />
          <span>{c.label} <span className="group__hint">({c.hint})</span></span>
        </label>
      ))}
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, margin: '8px 0' }}>
        <span>Tighten the stop to</span>
        <input type="number" min="0.1" max={MAX_TIGHTEN * 100} step="0.1" defaultValue={(s.tightenPct * 100).toFixed(1)} disabled={busy} style={{ width: 80 }}
          onBlur={(e) => { const v = Number(e.target.value) / 100; if (v !== s.tightenPct) save({ tightenPct: v }, `Tightened stops sit ${(v * 100).toFixed(1)}% from the price`) }} />
        <span className="group__hint">% from the price (each sell signal moves it closer, never back)</span>
      </label>
    </>
  )
}

/** "Now:" line on the Plugins tab. */
const recap = ({ settings }) => {
  const s = settings?.signalExit
  return s ? `bot positions: ${choiceText(s.mode, s).toLowerCase()}` : null
}

export default { panels: { 'open-position-fields': SellSignalField }, settings: Settings, recap }
