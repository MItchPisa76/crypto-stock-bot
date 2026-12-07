import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { Dialog } from './Controls.jsx'
import { venueName } from '../format.js'

/** Add a crypto pair on any supported exchange, a stock on Alpaca or a broker (IBKR, Saxo, Webull), or a currency pair on OANDA. */
export default function AddAssetDialog({ open, onClose, onAdded, existing }) {
  const [markets, setMarkets] = useState(null)
  const [kind, setKind] = useState('crypto')
  const [exchange, setExchange] = useState('binance')
  const [pair, setPair] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [broker, setBroker] = useState('')
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)

  useEffect(() => {
    if (open && !markets) api.get('/api/markets').then(setMarkets).catch(() => {})
    if (open) { setError(''); setPair(''); setResults(null) }
  }, [open, markets])

  const cryptoExchanges = (markets?.exchanges || ['binance']).filter((e) => e !== 'alpaca' && e !== 'oanda')
  const usdQuote = kind === 'crypto' && (markets?.usdExchanges || []).includes(exchange)
  const brokers = markets?.brokers || []
  const b = brokers.find((x) => x.id === broker) || brokers[0]
  const stockVenue = b && broker && broker !== 'alpaca' ? b.id : 'alpaca'
  const venue = { crypto: exchange, stock: stockVenue, forex: 'oanda' }[kind]
  const presets = kind === 'stock' && stockVenue !== 'alpaca' ? b?.presets : markets?.presets[{ crypto: usdQuote ? 'cryptoUsd' : 'crypto', stock: 'stocks', forex: 'forex' }[kind]]
  const forexOff = kind === 'forex' && markets && !markets.forex
  // broker ids keep the case of the exchange part (saxo:SAP:xetr); the broker checks them
  const typed = stockVenue !== 'alpaca' && kind === 'stock' ? pair.trim() : pair.trim().toUpperCase()
  const spec = typed && !forexOff ? (typed.startsWith(`${venue}:`) ? typed : `${venue}:${typed}`) : ''
  const search = async () => {
    if (!pair.trim()) return
    setSearching(true); setError('')
    try { setResults((await api.get(`/api/instruments?venue=${encodeURIComponent(stockVenue)}&q=${encodeURIComponent(pair.trim())}`)).results) } catch (err) { setError(err.message); setResults(null) } finally { setSearching(false) }
  }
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

        {kind === 'stock' && brokers.length > 0 && (
          <label className="field">
            <span>Broker</span>
            <select value={stockVenue} onChange={(e) => { setBroker(e.target.value); setPair(''); setResults(null) }}>
              <option value="alpaca">Alpaca</option>
              {brokers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        )}

        {!forexOff && <label className="field">
          <span>{kind === 'stock' && stockVenue !== 'alpaca' ? `Name or ticker, then Search. Or type the full id: ${b?.syntax}` : { crypto: `Pair, for example ${usdQuote ? 'ETH/USD' : 'ETH/USDT'}`, stock: 'Ticker, for example AAPL', forex: 'Currency pair, for example EUR/USD' }[kind]}</span>
          <input value={pair} onChange={(e) => { setPair(e.target.value); setResults(null) }} placeholder={{ crypto: usdQuote ? 'ETH/USD' : 'ETH/USDT', stock: stockVenue === 'alpaca' ? 'AAPL' : 'SAP', forex: 'EUR/USD' }[kind]} autoComplete="off" spellCheck="false" />
        </label>}
        {kind === 'stock' && stockVenue !== 'alpaca' && (
          <div><button type="button" className="btn btn--small" disabled={searching || !pair.trim()} onClick={search}>{searching ? 'Searching…' : 'Search'}</button></div>
        )}
        {results && (
          results.length ? (
            <ul className="addasset__results" aria-label="Search results">
              {results.map((r) => (
                <li key={r.spec}>
                  <button type="button" className={`chip chip--btn ${spec === r.spec ? 'chip--gain' : ''}`} onClick={() => setPair(r.spec)}>
                    {r.symbol} · {r.exchange} · {r.currency}
                  </button> <span className="group__hint">{r.name}</span>
                </li>
              ))}
            </ul>
          ) : <p className="group__hint">Nothing found. Try the company name or another ticker.</p>
        )}

        {presets && !forexOff && (
          <div className="presets" aria-label="Quick picks">
            {presets.map((p) => (
              <button key={p} type="button" className="chip chip--btn" onClick={() => setPair(p)}>{p}</button>
            ))}
          </div>
        )}

        {kind === 'crypto' && exchange === 'coinbase' && <p className="group__hint">Coinbase prices are public, so no keys are needed. Most coins trade against USD or USDC, and the first fee tier is 1.2% per buy and per sell.</p>}
        {kind === 'stock' && stockVenue !== 'alpaca' && b?.note && <p className="group__hint">{b.note}</p>}
        {kind === 'stock' && stockVenue !== 'alpaca' && b?.warning && <p className="cfg__warning">{b.warning}</p>}
        {kind === 'stock' && stockVenue === 'alpaca' && <p className="group__hint">Stocks come from Alpaca and need ALPACA_API_KEY and ALPACA_SECRET_KEY in your .env file. They trade during market hours only.</p>}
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
