/**
 * Dashboard parts of the live-twin plugin, found by client/src/pluginUi.js: its Settings dialog on the Plugins tab
 * (the limits and the alert switch) and its "Now:" line. The marks in the Portfolio table and the reasons in Inspect
 * are core (they read the status field "liveTwin", absent while the plugin is off).
 */
import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'

const LIMITS = [
  { id: 'pricePct', label: 'Entry or exit price', unit: '%', step: 0.05, hint: 'how far the real fill may be from the paper fill' },
  { id: 'feePts', label: 'Fee rate', unit: '% points', step: 0.01, hint: 'how far the fee the exchange charged may be from the paper fee' },
  { id: 'pnlPts', label: 'Result', unit: '% points', step: 0.1, hint: 'how far the real profit per unit (after fees) may be from the twin\'s' },
]

function Settings({ busy, onToast }) {
  const [s, setS] = useState(null)
  useEffect(() => {
    let alive = true
    api.get('/api/settings').then((r) => { if (alive) setS(r.liveTwin || null) }).catch(() => {})
    return () => { alive = false }
  }, [])
  if (!s) return null
  const save = async (patch, text) => {
    try {
      const r = await api.post('/api/settings', { liveTwin: patch })
      setS(r.settings?.liveTwin || s)
      onToast?.({ text })
    } catch (e) { onToast?.({ text: e.message, error: true }) }
  }
  return (
    <>
      <h3 className="group__title">Paper vs real money</h3>
      <p className="group__hint">
        Each real-money buy gets a paper twin: bought at the signal price with the paper slippage and fee, the same stop and targets, the same prices.
        A real trade is marked <strong>Paper ≠ real</strong> in the Portfolio table when it differs from its twin by more than these limits; Inspect says why.
        Prices and results are compared per unit, because real orders are sized from the real-money maximum order. Display only: real orders are not changed.
      </p>
      {LIMITS.map((l) => (
        <label key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, margin: '6px 0' }}>
          <span style={{ minWidth: 150 }}>{l.label}</span>
          <input type="number" min="0" step={l.step} defaultValue={s[l.id]} disabled={busy} style={{ width: 80 }}
            onBlur={(e) => { const v = Number(e.target.value); if (v !== s[l.id]) save({ [l.id]: v }, `${l.label}: flagged beyond ${v} ${l.unit}`) }} />
          <span className="group__hint">{l.unit}: {l.hint}</span>
        </label>
      ))}
      <label className="check">
        <input type="checkbox" checked={s.alert} disabled={busy} onChange={(e) => save({ alert: e.target.checked }, e.target.checked ? 'Flagged trades are now sent as alerts' : 'Flagged trades are no longer sent as alerts')} />
        <span>Send each flagged trade as an alert (email and Telegram, when they are set up)</span>
      </label>
    </>
  )
}

/** "Now:" line on the Plugins tab. */
const recap = ({ status }) => {
  const t = status?.liveTwin
  if (!t) return null
  return `${t.open} real ${t.open === 1 ? 'trade' : 'trades'} with a running twin, ${t.checked} checked, ${t.flagged} flagged`
}

export default { settings: Settings, recap }
