import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'

const MINUTE_CHOICES = [5, 10, 15, 30, 60]

/**
 * Settings of the market-close plugin. Shown only when the plugin is on (its "marketClose" settings exist).
 */
export default function MarketClose({ busy, onToast }) {
  const [s, setS] = useState(null)
  useEffect(() => {
    let alive = true
    api.get('/api/settings').then((r) => { if (alive) setS(r.marketClose || null) }).catch(() => {})
    return () => { alive = false }
  }, [])
  if (!s) return null

  const save = async (patch, text) => {
    try {
      const r = await api.post('/api/settings', { marketClose: patch })
      setS(r.settings?.marketClose || s)
      onToast?.({ text })
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    }
  }
  const choices = MINUTE_CHOICES.includes(s.minutes) ? MINUTE_CHOICES : [...MINUTE_CHOICES, s.minutes].sort((a, b) => a - b)

  return (
    <>
      <h3 className="group__title">Market close</h3>
      <label className="check">
        <input type="checkbox" checked={s.on} disabled={busy} onChange={(e) => save({ on: e.target.checked }, e.target.checked ? 'Positions are now sold before the market closes' : 'Positions are now kept over the market close')} />
        <span>Sell positions before their market closes</span>
      </label>
      {s.on && (
        <label htmlFor="market-close-minutes" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, margin: '6px 0' }}>
          <select id="market-close-minutes" value={s.minutes} disabled={busy} onChange={(e) => save({ minutes: Number(e.target.value) }, `Sold ${e.target.value} minutes before the close`)}>
            {choices.map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </select>
          <span>before the close</span>
        </label>
      )}
      <p className="group__hint">
        Stocks are sold before their exchange closes, on half days too; forex before the weekend, Friday at 17:00 New York time. In those last minutes it makes no new paper buys.
        Crypto never closes and is not affected. Paper positions only: real-money positions keep their exchange stop.
      </p>
    </>
  )
}
