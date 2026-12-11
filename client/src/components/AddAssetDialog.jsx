import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.js'
import { Dialog } from './Controls.jsx'
import { WaitNote } from './WaitNote.jsx'
import { pct, price, venueName } from '../format.js'
import { useLocalState } from '../hooks.js'
import { filterRows, loadMarketList, quotesOf, sortRows, volumeText } from '../marketList.js'

const SHOWN = 200 // rows drawn at once; typing narrows the rest

/**
 * Add crypto pairs on any supported exchange, stocks on Alpaca or a broker (IBKR, Saxo, Webull), or currency pairs on OANDA.
 * Exchanges with a market list: search it and tick one or more rows. "Type it yourself" for anything not listed.
 */
export default function AddAssetDialog({ open, onClose, onAdded, existing }) {
  const [markets, setMarkets] = useState(null)
  const [kind, setKind] = useLocalState('add-kind', 'crypto')
  const [exchange, setExchange] = useLocalState('add-exchange', 'binance')
  const [broker, setBroker] = useLocalState('add-broker', 'alpaca')
  const [manual, setManual] = useState(false)
  const [pair, setPair] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)
  // market list
  const [list, setList] = useState({ venue: null, loading: false, data: null, error: '' })
  const [q, setQ] = useState('')
  const [quote, setQuote] = useState('')
  const [spotOnly, setSpotOnly] = useState(true)
  const [availableOnly, setAvailableOnly] = useState(false) // hide assets already added and markets not trading
  const [sort, setSort] = useState('volume')
  const [activeIdx, setActiveIdx] = useState(0)
  const [selected, setSelected] = useState([])
  const [progress, setProgress] = useState(null) // { done, total, current, results: [{ id, ok, message }] }
  const listRef = useRef(null)

  useEffect(() => {
    if (open && !markets) api.get('/api/markets').then(setMarkets).catch(() => {})
    if (open) { setError(''); setPair(''); setResults(null); setSelected([]); setProgress(null); setQ(''); setManual(false) }
  }, [open, markets])

  const cryptoExchanges = (markets?.exchanges || ['binance']).filter((e) => e !== 'alpaca' && e !== 'oanda')
  const usdQuote = kind === 'crypto' && (markets?.usdExchanges || []).includes(exchange)
  const brokers = markets?.brokers || []
  const stockVenue = brokers.some((x) => x.id === broker) ? broker : 'alpaca'
  const b = brokers.find((x) => x.id === stockVenue)
  const venue = { crypto: exchange, stock: stockVenue, forex: 'oanda' }[kind] || exchange
  const forexOff = kind === 'forex' && markets && !markets.forex
  const brokerSearch = kind === 'stock' && stockVenue !== 'alpaca' && !b?.list // brokers with a full list (eToro) show it like Alpaca
  const listMode = !manual && !brokerSearch && !forexOff
  const max = markets?.max || 30

  // load the venue's list when the dialog opens or the venue changes
  const load = (refresh = false) => {
    setList({ venue, loading: true, data: null, error: '' })
    loadMarketList(venue, { refresh })
      .then((data) => setList((l) => (l.venue === venue ? { venue, loading: false, data, error: '' } : l)))
      .catch((err) => setList((l) => (l.venue === venue ? { venue, loading: false, data: null, error: err.message } : l)))
  }
  useEffect(() => {
    if (!open || !listMode) return
    if (list.venue !== venue || (!list.data && !list.loading && !list.error)) load()
    setQuote(''); setActiveIdx(0); setSelected([])
  }, [open, venue, listMode]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = list.venue === venue && list.data ? list.data.assets : []
  const hasVolume = !!list.data?.volume
  const quotes = useMemo(() => quotesOf(rows), [rows])
  const showSpot = kind === 'crypto' && rows.some((r) => r.type === 'leveraged' || !r.active)
  const matches = useMemo(
    () => sortRows(filterRows(rows, { q, quote, spotOnly: showSpot ? spotOnly : false }), hasVolume ? sort : 'az')
      .filter((r) => !availableOnly || (r.active && !existing.includes(r.id))),
    [rows, q, quote, spotOnly, showSpot, sort, hasVolume, availableOnly, existing],
  )
  const shown = matches.slice(0, SHOWN)
  const isAdded = (id) => existing.includes(id)
  const pickable = (r) => r.active && !isAdded(r.id)
  useEffect(() => { setActiveIdx(0) }, [q, quote, spotOnly, sort, availableOnly])
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx])

  const toggle = (r) => {
    if (!r || !pickable(r)) return
    setSelected((s) => (s.includes(r.id) ? s.filter((x) => x !== r.id) : [...s, r.id]))
    setError('')
  }
  const onSearchKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx((i) => Math.min(i + 1, shown.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Home' && e.ctrlKey) { e.preventDefault(); setActiveIdx(0) }
    else if (e.key === 'Enter') { e.preventDefault(); toggle(shown[activeIdx]) }
    else if (e.key === 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ('') } // a second Escape closes the dialog
  }

  // type it yourself (and the broker search)
  const typed = brokerSearch ? pair.trim() : pair.trim().toUpperCase() // broker ids keep the case of the exchange part (saxo:SAP:xetr)
  const spec = !listMode && typed && !forexOff ? (typed.startsWith(`${venue}:`) ? typed : `${venue}:${typed}`) : ''
  const taken = !!spec && existing.includes(spec)
  const search = async () => {
    if (!pair.trim()) return
    setSearching(true); setError('')
    try { setResults((await api.get(`/api/instruments?venue=${encodeURIComponent(stockVenue)}&q=${encodeURIComponent(pair.trim())}`)).results) } catch (err) { setError(err.message); setResults(null) } finally { setSearching(false) }
  }
  const presets = kind === 'stock' && stockVenue !== 'alpaca' ? b?.presets : markets?.presets?.[{ crypto: usdQuote ? 'cryptoUsd' : 'crypto', stock: 'stocks', forex: 'forex' }[kind]]

  const addOne = async (s) => (await api.post('/api/assets', { spec: s })).asset
  const submit = async (e) => {
    e?.preventDefault()
    if (saving) return
    setError('')
    if (!listMode) {
      if (!spec || taken) return
      setSaving(true)
      try { onAdded(await addOne(spec)) } catch (err) { setError(err.message) } finally { setSaving(false) }
      return
    }
    const ids = selected.filter((id) => !isAdded(id))
    if (!ids.length) return
    setSaving(true)
    if (ids.length === 1) {
      try { onAdded(await addOne(ids[0])) } catch (err) { setError(err.message) } finally { setSaving(false) }
      return
    }
    // several: one after the other (each loads its price history); an error skips only that one
    const out = []
    let last = null
    for (const [i, id] of ids.entries()) {
      setProgress({ done: i, total: ids.length, current: id, results: [...out] })
      try { last = await addOne(id); out.push({ id, ok: true }) } catch (err) { out.push({ id, ok: false, message: err.message }) }
    }
    setSaving(false)
    const failed = out.filter((r) => !r.ok)
    if (!failed.length) { setProgress(null); onAdded(last, ids.length); return }
    setProgress({ done: ids.length, total: ids.length, current: null, results: out })
    setSelected(failed.map((r) => r.id))
  }

  const nSel = selected.length
  const label = saving
    ? (progress ? `Adding ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : 'Loading history')
    : listMode && nSel > 1 ? `Add ${nSel} assets` : 'Add asset'
  const canAdd = listMode ? nSel > 0 : !!spec && !taken
  const room = max - existing.length
  const symbolOf = (id) => id.slice(id.indexOf(':') + 1)
  const sourceOf = (id) => { const v = id.slice(0, id.indexOf(':')); return brokers.find((x) => x.id === v)?.name || venueName(v) }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add an asset"
      wide
      actions={
        <>
          <button className="btn" onClick={onClose}>{progress && !saving ? 'Close' : 'Cancel'}</button>
          <button className="btn btn--solid" onClick={submit} disabled={!canAdd || saving}>{label}</button>
        </>
      }
    >
      <form className="addasset" onSubmit={submit}>
        <div className="seg" role="radiogroup" aria-label="Asset type">
          {[['crypto', 'Crypto'], ['stock', 'Stock'], ['forex', 'Forex']].map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={kind === v} onClick={() => { setKind(v); setPair(''); setResults(null) }}>{l}</button>
          ))}
        </div>

        {kind === 'crypto' && (
          <label className="field">
            <span>Exchange</span>
            <select value={exchange} onChange={(e) => { setExchange(e.target.value); setPair('') }}>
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

        {listMode && (
          <MarketPicker
            venue={venue} list={list} rows={rows} matches={matches} shown={shown} quotes={quotes} hasVolume={hasVolume}
            q={q} setQ={setQ} quote={quote} setQuote={setQuote} showSpot={showSpot} spotOnly={spotOnly} setSpotOnly={setSpotOnly} availableOnly={availableOnly} setAvailableOnly={setAvailableOnly}
            sort={sort} setSort={setSort} activeIdx={activeIdx} setActiveIdx={setActiveIdx} onKey={onSearchKey} listRef={listRef}
            selected={selected} toggle={toggle} isAdded={isAdded} kind={kind}
            onRetry={() => load(true)} onManual={() => { setManual(true); setError('') }}
          />
        )}

        {!listMode && !forexOff && (
          <>
            <label className="field">
              <span>{brokerSearch ? `Name or ticker, then Search. Or type the full id: ${b?.syntax}` : { crypto: `Pair, for example ${usdQuote ? 'ETH/USD' : 'ETH/USDT'}`, stock: 'Ticker, for example AAPL', forex: 'Currency pair, for example EUR/USD' }[kind]}</span>
              <input value={pair} onChange={(e) => { setPair(e.target.value); setResults(null) }} placeholder={{ crypto: usdQuote ? 'ETH/USD' : 'ETH/USDT', stock: stockVenue === 'alpaca' ? 'AAPL' : 'SAP', forex: 'EUR/USD' }[kind]} autoComplete="off" spellCheck="false" autoFocus={manual} />
            </label>
            {brokerSearch && (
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
            {presets && (
              <div className="presets" aria-label="Quick picks">
                {presets.map((p) => <button key={p} type="button" className="chip chip--btn" onClick={() => setPair(p)}>{p}</button>)}
              </div>
            )}
            {manual && <div><button type="button" className="linkbtn" onClick={() => { setManual(false); setError('') }}>Back to the list</button></div>}
            {brokerSearch && <p className="group__hint">There is no full list for {b?.name} yet: search by name or ticker.</p>}
          </>
        )}

        {kind === 'crypto' && exchange === 'coinbase' && <p className="group__hint">Coinbase prices are public, so no keys are needed. Most coins trade against USD or USDC, and the first fee tier is 1.2% per buy and per sell.</p>}
        {brokerSearch && b?.note && <p className="group__hint">{b.note}</p>}
        {brokerSearch && b?.warning && <p className="cfg__warning">{b.warning}</p>}
        {kind === 'stock' && stockVenue === 'alpaca' && <p className="group__hint">Stocks come from Alpaca and need ALPACA_API_KEY and ALPACA_SECRET_KEY. They trade during market hours only.</p>}
        {forexOff && (
          <p className="group__hint">
            Forex is optional and off: it needs OANDA_API_TOKEN in your .env file (a free practice account works), then a restart.
            {markets.parkedForex?.length ? ` Your saved pairs (${markets.parkedForex.map((s) => s.split(':')[1]).join(', ')}) are kept and come back when it is on.` : ''}
          </p>
        )}
        {kind === 'forex' && !forexOff && <p className="group__hint">Currency prices come from OANDA and need OANDA_API_TOKEN (a free practice account works). There is no commission: each buy and sell pays half the live spread. The market is closed from Friday 5 pm to Sunday 5 pm New York time.</p>}
        {listMode && nSel > room && <p className="cfg__warning" role="note">You can watch up to {max} assets: {room > 0 ? `only ${room} more fit` : 'the list is full'}.</p>}
        {saving && !progress && <WaitNote what="the price history" source={sourceOf(listMode ? selected.find((x) => !isAdded(x)) || `${venue}:` : spec || `${venue}:`)} />}
        {progress && (
          <div className="addasset__progress" aria-live="polite">
            {saving && progress.current && <WaitNote key={progress.current} what={`the price history of ${symbolOf(progress.current)} (${progress.done + 1} of ${progress.total})`} source={sourceOf(progress.current)} />}
            {progress.results.length > 0 && (
              <ul className="addasset__done">
                {progress.results.map((r) => (
                  <li key={r.id} className={r.ok ? 'is-ok' : 'is-err'}>
                    <strong>{symbolOf(r.id)}</strong> {r.ok ? 'added' : `not added: ${r.message}`}
                  </li>
                ))}
              </ul>
            )}
            {!saving && progress.results.some((r) => !r.ok) && <p className="group__hint">The ones not added stay ticked: fix the cause and press Add again, or untick them.</p>}
          </div>
        )}
        {taken && <p className="form-error" role="alert">This one is already in your list.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
    </Dialog>
  )
}

function MarketPicker({ venue, list, rows, matches, shown, quotes, hasVolume, q, setQ, quote, setQuote, showSpot, spotOnly, setSpotOnly, availableOnly, setAvailableOnly, sort, setSort, activeIdx, setActiveIdx, onKey, listRef, selected, toggle, isAdded, kind, onRetry, onManual }) {
  const name = (list.venue === venue && list.data?.server?.name) || venueName(venue) // the server knows plugin venues by name (eToro)
  const listId = `markets-${venue}`
  if (list.venue !== venue || list.loading || (!list.data && !list.error)) {
    return <WaitNote key={venue} className="markets__state" what="the list of assets" source={name} />
  }
  if (list.error) {
    return (
      <div className="markets__state markets__state--error" role="alert">
        <p>{list.error}</p>
        <div className="markets__actions">
          <button type="button" className="btn btn--small" onClick={onRetry}>Try again</button>
          <button type="button" className="btn btn--small btn--solid" onClick={onManual}>Type it yourself</button>
        </div>
      </div>
    )
  }
  const d = list.data
  const active = shown[activeIdx]
  const mixed = rows.some((r) => r.type === 'crypto' || r.type === 'cfd') // a broker list with stocks, crypto and CFDs (eToro)
  const thing = mixed ? 'assets' : kind === 'stock' ? 'stocks' : kind === 'forex' ? 'pairs' : 'markets'
  const openNow = isOpenNow(d.hours)
  return (
    <div className="markets">
      {d.stale && <p className="cfg__warning" role="note">Showing the list saved {ago(d.updatedAt)}. {d.message}</p>}
      {d.note && <p className="group__hint">{d.note}</p>}
      <ServerInfo server={d.server} hours={d.hours} />
      <label className="field">
        <span>Search {rows.length.toLocaleString('en-US')} {thing} on {name}</span>
        <input
          type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
          placeholder={mixed ? 'Ticker, company, coin or market, for example AAPL, BTC or GOLD' : kind === 'stock' ? 'Ticker or company, for example AAPL' : kind === 'forex' ? 'EUR, USD/JPY…' : 'Coin, for example BTC'}
          role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={active ? optId(venue, active.id) : undefined}
          autoComplete="off" spellCheck="false" autoFocus
        />
      </label>
      <div className="markets__filters">
        {quotes.length > 1 && (
          <label className="markets__quote">
            <span className="visually-hidden">Quote currency</span>
            <select value={quote} onChange={(e) => setQuote(e.target.value)} aria-label="Quote currency">
              <option value="">All quote currencies</option>
              {quotes.map((x) => <option key={x.quote} value={x.quote}>{x.quote} ({x.count.toLocaleString('en-US')})</option>)}
            </select>
          </label>
        )}
        {showSpot && (
          <label className="check" title="Hides leveraged tokens and markets that are not trading">
            <input type="checkbox" checked={spotOnly} onChange={(e) => setSpotOnly(e.target.checked)} /> Spot only
          </label>
        )}
        <label className="check" title="Hides the assets you already added and markets that are not trading">
          <input type="checkbox" checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} /> Available only
        </label>
        {hasVolume && (
          <div className="seg seg--small" role="radiogroup" aria-label="Sort">
            <button type="button" role="radio" aria-checked={sort === 'volume'} onClick={() => setSort('volume')}>Most traded</button>
            <button type="button" role="radio" aria-checked={sort === 'az'} onClick={() => setSort('az')}>A to Z</button>
          </div>
        )}
      </div>
      <p className="markets__count" aria-live="polite">
        {matches.length === 0 ? 'No matches' : `${matches.length.toLocaleString('en-US')} ${matches.length === 1 ? 'match' : 'matches'}`}
        {matches.length > shown.length && `, showing the first ${shown.length}: type to narrow it down`}
        {!hasVolume && rows.length > 0 && ` · A to Z${kind === 'crypto' ? `: ${name} gives no 24h volumes here` : ''}`}
        {selected.length > 0 && ` · ${selected.length} selected`}
      </p>
      <ul className="markets__list" id={listId} role="listbox" aria-multiselectable="true" aria-label={`Assets on ${name}`} ref={listRef}>
        {shown.map((r, i) => {
          const added = isAdded(r.id)
          const on = selected.includes(r.id)
          const off = added || !r.active
          return (
            <li
              key={r.id} id={optId(venue, r.id)} data-idx={i} role="option" aria-selected={on} aria-disabled={off || undefined}
              className={`markets__row${i === activeIdx ? ' is-active' : ''}${on ? ' is-on' : ''}${off ? ' is-off' : ''}`}
              onMouseDown={(e) => e.preventDefault()} onClick={() => { setActiveIdx(i); toggle(r) }}
            >
              <span className="markets__box" aria-hidden="true">{on ? '✓' : ''}</span>
              <span className="markets__name">
                <span className="markets__title">
                  <strong>{r.symbol}</strong>
                  {added ? <span className="chip">Added</span>
                    : !r.active ? <span className="chip chip--warn">Not trading</span>
                      : r.type === 'leveraged' ? <span className="chip chip--warn">Leveraged token</span>
                        : r.type === 'cfd' ? <span className="chip" title="A contract on the price: paper trading and backtests only for now">CFD · paper</span>
                        : d.hours && !d.hours.always && openNow !== null ? <span className={`chip ${openNow ? 'chip--gain' : ''}`}>{openNow ? 'Open' : 'Closed'}</span> : null}
                </span>
                {subtitle(r, kind) && <small>{subtitle(r, kind)}</small>}
                {details(r, d.hours).length > 0 && <small className="markets__facts" title="Trading fee per buy or sell · smallest order the exchange accepts · lowest and highest price in the last 24 hours">{details(r, d.hours).join(' · ')}</small>}
              </span>
              <span className="markets__meta">
                {num(r.last) && (
                  <span className="markets__price">
                    {priceText(r.last)} {r.quote}
                    {num(r.change24h) && <span className={r.change24h > 0 ? 'gain' : r.change24h < 0 ? 'loss' : ''}> {pct(r.change24h, 1, true)}</span>}
                  </span>
                )}
                {num(r.volume24h) && <span className="markets__vol" title="Traded in the last 24 hours">24h {volumeText(r.volume24h, r.quote)}</span>}
              </span>
            </li>
          )
        })}
      </ul>
      <button type="button" className="linkbtn" onClick={onManual}>Not in the list? Type it yourself</button>
    </div>
  )
}

const num = (v) => typeof v === 'number' && Number.isFinite(v)
/** Small prices (PEPE, SHIB) keep 3 significant digits instead of rounding to 0.00. */
function priceText(v) {
  if (Math.abs(v) > 0 && Math.abs(v) < 0.001) return Number(v.toPrecision(3)).toString()
  return price(v)
}
const plain = (v) => Number(v).toLocaleString(undefined, { maximumSignificantDigits: 6 })
const feeText = (f) => `${(f * 100).toFixed(f * 100 < 0.1 ? 3 : 2).replace(/0+$/, '').replace(/\.$/, '')}%`
const CFD_MARKET = { index: 'index CFD', commodity: 'commodity CFD', forex: 'currency CFD' }
/** Second line: the name, then where it trades. */
function subtitle(r, kind) {
  if (r.type === 'crypto') return [r.name, 'crypto'].filter(Boolean).join(' · ')
  if (r.type === 'cfd') return [r.name, CFD_MARKET[r.market] || 'CFD'].filter(Boolean).join(' · ')
  if (kind === 'stock') return [r.name, r.exchange].filter(Boolean).join(' · ')
  if (kind === 'forex') return r.name || ''
  return [r.name, r.quote && `in ${r.quote}`].filter(Boolean).join(' · ')
}
/** Third line: the facts that matter before buying. */
function details(r, hours) {
  const out = []
  if (hours) out.push(hours.always || r.type === 'crypto' ? 'open 24/7' : r.type === 'forex' || r.type === 'cfd' ? 'Sun 17:00–Fri 17:00 New York' : 'Mon–Fri 9:30–16:00 New York')
  if (num(r.takerFee)) out.push(`fee ${feeText(r.takerFee)}`)
  if (num(r.minCost)) out.push(`min order ${plain(r.minCost)} ${r.quote}`)
  else if (num(r.minAmount)) out.push(`min order ${plain(r.minAmount)} ${r.base}`)
  if (num(r.low24h) && num(r.high24h)) out.push(`24h ${priceText(r.low24h)}–${priceText(r.high24h)}`)
  if (r.type === 'stock' && typeof r.fractionable === 'boolean') out.push(r.fractionable ? 'fractional shares' : 'whole shares only')
  return out
}
/** Open right now? Worked out again from the next open / close, since the list can be a few minutes old. */
function isOpenNow(h, now = Date.now()) {
  if (!h) return null
  if (h.always) return true
  if (h.open) return !h.nextClose || now < h.nextClose
  return !!h.nextOpen && now >= h.nextOpen
}
const when = (ts) => new Date(ts).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })

/** Where the prices come from and when the market is open. */
function ServerInfo({ server, hours }) {
  if (!server && !hours) return null
  const open = isOpenNow(hours)
  const st = server?.status
  const conn = st && { ok: 'connected', demo: 'running', closed: 'connected, market closed', slow: 'no answer lately', down: 'not connected', stopped: 'bot stopped', off: 'not set up' }[st.state]
  return (
    <div className="markets__server">
      {server && (
        <p>
          <span className={`dot ${st ? (st.state === 'down' ? 'dot--off' : st.state === 'slow' ? 'dot--warn' : 'dot--on') : ''}`} aria-hidden="true" />{' '}
          <strong>Server: {server.name}</strong> · {server.how}
          {conn && <> · {conn}{st.lastAt && st.state !== 'down' ? `, last price ${new Date(st.lastAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : ''}</>}
          {st?.error && <span className="loss"> ({st.error})</span>}
        </p>
      )}
      {hours && (
        <p>
          <strong className={open ? 'gain' : open === false ? 'loss' : ''}>{hours.always ? 'Open 24/7' : open ? 'Open now' : 'Closed now'}</strong>
          {!hours.always && open && hours.nextClose && ` · closes ${when(hours.nextClose)} your time`}
          {!hours.always && !open && hours.nextOpen && ` · opens ${when(hours.nextOpen)} your time`}
          {!hours.always && <> · {hours.hours}{hours.holidays ? '' : ', holidays not included'}</>}
        </p>
      )}
    </div>
  )
}

const optId = (venue, id) => `opt-${venue}-${id.replace(/[^A-Za-z0-9]/g, '_')}`
function ago(ts) {
  if (!ts) return 'earlier'
  const m = Math.round((Date.now() - ts) / 60_000)
  return m < 60 ? `${m} minutes ago` : m < 48 * 60 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`
}
