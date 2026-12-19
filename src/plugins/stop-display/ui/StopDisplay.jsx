import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'

const PLACES = [
  { key: 'chart', label: 'Price chart', hint: 'A red line that steps up with the price, labelled with the stop the bot sells at now. The first stop-loss stays as a faint dotted line.' },
  { key: 'table', label: 'Positions table and position properties', hint: 'The Stop-loss column and the properties show the stop the bot sells at now, marked "trailing" or "after the take-profit" when it moved.' },
  { key: 'telegram', label: 'Telegram /info', hint: 'Adds "Sells now at …" with the reason.' },
]

/** Settings of the stop-display plugin: where to show the stop the bot really uses now. */
export default function StopDisplay({ busy, onToast }) {
  const [s, setS] = useState(null)
  useEffect(() => {
    let alive = true
    api.get('/api/settings').then((r) => { if (alive) setS(r.stopDisplay || null) }).catch(() => {})
    return () => { alive = false }
  }, [])
  if (!s) return null

  const save = async (key, on) => {
    try {
      const r = await api.post('/api/settings', { stopDisplay: { [key]: on } })
      setS(r.settings?.stopDisplay || { ...s, [key]: on })
      onToast?.({ text: `${PLACES.find((p) => p.key === key).label}: current stop ${on ? 'shown' : 'hidden'}` })
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    }
  }

  return (
    <>
      <h3 className="group__title">Current stop</h3>
      <p className="group__hint">
        A trailing stop follows the price up, and after the take-profit the stop is raised. Choose where to see the price the bot would really sell at now.
        This only changes what you see: the stops themselves stay the same.
      </p>
      {PLACES.map((p) => (
        <label key={p.key} className="check" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" checked={!!s[p.key]} disabled={busy} onChange={(e) => save(p.key, e.target.checked)} />
          <span><strong>{p.label}</strong><br /><span className="group__hint">{p.hint}</span></span>
        </label>
      ))}
    </>
  )
}
