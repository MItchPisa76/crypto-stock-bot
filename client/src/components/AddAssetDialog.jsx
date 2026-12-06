import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { Dialog } from './Controls.jsx'
import { venueName } from '../format.js'

/** Add a crypto pair on any supported exchange, a stock on Alpaca, or a currency pair on OANDA. */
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

  const cryptoExchanges = (markets?.exchanges || ['binance']).filter((e) => e !== 'alpaca' && e !== 'oanda')
  const usdQuote = kind === 'crypto' && (markets?.usdExchanges || []).includes(exchange)
  const presets = markets?.presets[{ crypto: usdQuote ? 'cryptoUsd' : 'crypto', stock: 'stocks', forex: 'forex' }[kind]]
  const venue = { crypto: exchange, stock: 'alpaca', forex: 'oanda' }[kind]
  const forexOff = kind === 'forex' && markets && !markets.forex
  const spec = pair.trim() && !forexOff ? `${venue}:${pair.trim().toUpperCase()}` : ''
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
          {[['crypto', 'Crypto'], ['stock', 'Stock'], ['forex', 'Forex']].map(([v, l]) => (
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

        {!forexOff && <label className="field">
          <span>{{ crypto: `Pair, for example ${usdQuote ? 'ETH/USD' : 'ETH/USDT'}`, stock: 'Ticker, for example AAPL', forex: 'Currency pair, for example EUR/USD' }[kind]}</span>
          <input value={pair} onChange={(e) => setPair(e.target.value)} placeholder={{ crypto: usdQuote ? 'ETH/USD' : 'ETH/USDT', stock: 'AAPL', forex: 'EUR/USD' }[kind]} autoComplete="off" spellCheck="false" />
        </label>}

        {presets && !forexOff && (
          <div className="presets" aria-label="Quick picks">
            {presets.map((p) => (
              <button key={p} type="button" className="chip chip--btn" onClick={() => setPair(p)}>{p}</button>
            ))}
          </div>
        )}

        {kind === 'crypto' && exchange === 'coinbase' && <p className="group__hint">Coinbase prices are public, so no keys are needed. Most coins trade against USD or USDC, and the first fee tier is 1.2% per buy and per sell.</p>}
        {kind === 'stock' && <p className="group__hint">Stocks come from Alpaca and need ALPACA_API_KEY and ALPACA_SECRET_KEY in your .env file. They trade during market hours only.</p>}
        {forexOff && (
          <p className="group__hint">
            Forex is optional and off: it needs OANDA_API_TOKEN in your .env file (a free practice account works), then a restart.
            {markets.parkedForex?.length ? ` Your saved pairs (${markets.parkedForex.map((s) => s.split(':')[1]).join(', ')}) are kept and come back when it is on.` : ''}
          </p>
        )}
        {kind === 'forex' && !forexOff && <p className="group__hint">Currency prices come from OANDA and need OANDA_API_TOKEN in your .env file (a free practice account works). There is no commission: each buy and sell pays half the live spread. The market is closed from Friday 5 pm to Sunday 5 pm New York time.</p>}
        {taken && <p className="form-error" role="alert">This one is already in your list.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
    </Dialog>
  )
}
