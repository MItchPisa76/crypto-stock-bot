import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { Dialog } from './Controls.jsx'
import { venueName } from '../format.js'

/** Add a crypto pair on any supported exchange, or a stock on Alpaca. */
export default function AddAssetDialog({ open, onClose, onAdded, existing }) {
  const [markets, setMarkets] = useState(null)
  const [kind, setKind] = useState('crypto')
  const [exchange, setExchange] = useState('binance')
  const [pair, setPair] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open && !markets) api.get('/api/markets').then(setMarkets).catch(() => {})
    if (open) { setError(''); setPair('') }
  }, [open, markets])

  const cryptoExchanges = (markets?.exchanges || ['binance']).filter((e) => e !== 'alpaca')
  const presets = kind === 'crypto' ? markets?.presets.crypto : markets?.presets.stocks
  const spec = pair.trim() ? (kind === 'crypto' ? `${exchange}:${pair.trim().toUpperCase()}` : `alpaca:${pair.trim().toUpperCase()}`) : ''
  const taken = !!spec && existing.includes(spec)

  const submit = async (e) => {
    e?.preventDefault()
    if (!spec || taken) return
    setSaving(true)
    setError('')
    try {
      const res = await api.post('/api/assets', { spec })
      onAdded(res.asset)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add an asset"
      actions={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn--solid" onClick={submit} disabled={!spec || taken || saving}>{saving ? 'Loading history' : 'Add asset'}</button>
        </>
      }
    >
      <form className="addasset" onSubmit={submit}>
        <div className="seg" role="radiogroup" aria-label="Asset type">
          {[['crypto', 'Crypto'], ['stock', 'Stock']].map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={kind === v} onClick={() => { setKind(v); setPair('') }}>{l}</button>
          ))}
        </div>

        {kind === 'crypto' && (
          <label className="field">
            <span>Exchange</span>
            <select value={exchange} onChange={(e) => setExchange(e.target.value)}>
              {cryptoExchanges.map((x) => <option key={x} value={x}>{venueName(x)}</option>)}
            </select>
          </label>
        )}

        <label className="field">
          <span>{kind === 'crypto' ? 'Pair, for example ETH/USDT' : 'Ticker, for example AAPL'}</span>
          <input value={pair} onChange={(e) => setPair(e.target.value)} placeholder={kind === 'crypto' ? 'ETH/USDT' : 'AAPL'} autoComplete="off" spellCheck="false" />
        </label>

        {presets && (
          <div className="presets" aria-label="Quick picks">
            {presets.map((p) => (
              <button key={p} type="button" className="chip chip--btn" onClick={() => setPair(p)}>{p}</button>
            ))}
          </div>
        )}

        {kind === 'stock' && <p className="group__hint">Stocks come from Alpaca and need ALPACA_KEY and ALPACA_SECRET in your .env file. They trade during market hours only.</p>}
        {taken && <p className="form-error" role="alert">This one is already in your list.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
    </Dialog>
  )
}
