import { useEffect, useState } from 'react'
import { api } from '../api.js'

/**
 * A position's own reactions to the signals (signals plugin, src/strategy/signals.js): one select per reaction,
 * '' = as the strategy says. `choices` and `base` (the strategy's values) come from GET /api/open (signalChoices, signals).
 * Nothing is drawn when the plugin is off (no choices).
 */
export default function SignalReactions({ choices = [], base = {}, values = {}, onChange, disabled = false }) {
  if (!choices.length) return null
  const labelOf = (o, v) => (o.choices.find((c) => c.value === v)?.label || v || '').toLowerCase()
  return (
    <div className="reactions">
      {choices.map((o) => (
        <label className="field" key={o.key}>
          <span>{o.label}</span>
          <select value={values[o.key] ?? ''} disabled={disabled} onChange={(e) => onChange({ ...values, [o.key]: e.target.value })}>
            <option value="">As the strategy says ({labelOf(o, base[o.key])})</option>
            {o.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      ))}
    </div>
  )
}

/** Only the reactions set for the position itself ('' = as the strategy says, left out). */
export const ownOnly = (values = {}) => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '' && v !== null && v !== undefined))

/**
 * In a position's dialog: its reactions, changed and saved at once (POST /api/positions/signals). Paper and real money.
 * `own` = the position's own reactions as saved (signals, plus the older signalExit).
 */
export function PositionSignals({ symbol, own = {}, onToast }) {
  const [info, setInfo] = useState(null)
  const [values, setValues] = useState(own)
  const [saving, setSaving] = useState(false)
  const ownText = JSON.stringify(own)
  useEffect(() => { setValues(own) }, [ownText]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true
    api.get(`/api/open?symbol=${encodeURIComponent(symbol)}`).then((d) => live && setInfo(d)).catch(() => live && setInfo(null))
    return () => { live = false }
  }, [symbol])
  if (!info?.signalChoices?.length) return null
  const save = async (next) => {
    setValues(next)
    setSaving(true)
    try {
      await api.post('/api/positions/signals', { symbol, signals: ownOnly(next) })
      onToast?.({ text: 'Reactions saved for this position' })
    } catch (err) {
      onToast?.({ text: err.message, error: true })
      setValues(own)
    } finally {
      setSaving(false)
    }
  }
  return (
    <details className="group reactions__box">
      <summary className="group__title">Reactions to signals</summary>
      <p className="group__hint">Only for this position; saved at once. The stop-loss, take-profit and trailing stop always stay.</p>
      <SignalReactions choices={info.signalChoices} base={info.signals || {}} values={values} onChange={save} disabled={saving} />
    </details>
  )
}
