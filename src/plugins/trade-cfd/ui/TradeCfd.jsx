import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { splitId, venueName } from '../../../../client/src/format.js'

const CHOICES = [
  { value: 'long', label: 'Long only' },
  { value: 'short', label: 'Short only' },
  { value: 'both', label: 'Long and short' },
]
const label = (v) => CHOICES.find((c) => c.value === v)?.label || v

/** Settings of the trade-cfd plugin: which way each asset may trade in paper (long, short or both). */
export default function TradeCfd({ symbols, busy, onToast }) {
  const [s, setS] = useState(null)
  useEffect(() => {
    let alive = true
    api.get('/api/settings').then((r) => { if (alive) setS(r.cfd || null) }).catch(() => {})
    return () => { alive = false }
  }, [])
  if (!s) return null

  const save = async (patch, text) => {
    try {
      const r = await api.post('/api/settings', { cfd: patch })
      setS(r.settings?.cfd || s)
      onToast?.({ text })
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    }
  }

  return (
    <>
      <h3 className="group__title">Long and short</h3>
      <p className="group__hint">
        A short sells first and buys back later, so it gains when the price falls. It opens when the strategy would sell and closes when it
        would buy; its stop-loss is above the price it sold at. Paper trading and backtests only: real money always stays long.
      </p>
      <label className="field">
        <span>Every asset, unless chosen below</span>
        <select value={s.direction} disabled={busy} onChange={(e) => save({ direction: e.target.value }, `Every asset: ${label(e.target.value).toLowerCase()}`)}>
          {CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </label>
      {(symbols || []).map((a) => {
        const { venue, symbol } = splitId(a.symbol)
        const own = s.assets?.[a.symbol]
        return (
          <label key={a.symbol} className="field">
            <span>{symbol} <span className="group__hint">{venueName(venue)}{a.live ? ', real money: long only' : ''}</span></span>
            <select value={own || ''} disabled={busy || a.live} onChange={(e) => save({ assets: { [a.symbol]: e.target.value || null } }, `${symbol}: ${e.target.value ? label(e.target.value).toLowerCase() : 'as every asset'}`)}>
              <option value="">As every asset ({label(s.direction).toLowerCase()})</option>
              {CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
        )
      })}
    </>
  )
}
