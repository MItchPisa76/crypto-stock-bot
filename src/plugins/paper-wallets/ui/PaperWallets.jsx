/**
 * The paper cash of each currency with a button to move money between dollars and euro. In the Portfolio view
 * (place 'portfolio-top') and in the plugin's Settings dialog.
 */
import { useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { Dialog } from '../../../../client/src/components/Controls.jsx'
import { accountCurrency, currencySign, localNumber, money, usd } from '../../../../client/src/format.js'
import { amountOf, dollarsPerEuro, partOf, wayOf } from './move.js'
import './wallets.css'

const NAMES = { USD: 'dollars', EUR: 'euro' }
const amountIn = (v, ccy) => `${money(v)} ${currencySign(ccy)}`

export default function PaperWallets({ status }) {
  const [view, setView] = useState(null) // the server's view while the dialog is open
  const [into, setInto] = useState(true)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const wallets = status.wallets
  const other = accountCurrency() === 'EUR' ? 'USD' : 'EUR'

  if (status.currencyOff) return null // one of the two currencies is switched off: no second cash to speak of

  const run = async (job, done) => {
    setWorking(true)
    setError('')
    try { done(await job()) } catch (e) { setError(e.message) } finally { setWorking(false) }
  }
  const open = () => run(() => api.get('/api/paper-wallets'), (v) => { setText(''); setInto(true); setView(v) })
  const close = () => { setView(null); setError('') }

  const way = view && wayOf(view, into)
  const amount = amountOf(text)
  const tooMuch = !!way && amount !== null && amount > way.free + 0.005
  const ready = !!view?.rate && amount !== null && !tooMuch

  return (
    <div className="pwallets">
      <span>
        Paper cash: {wallets ? wallets.map((w) => amountIn(w.cash, w.ccy)).join(' and ') : usd(status.cash)}
      </span>
      <button type="button" className="btn btn--small" disabled={working} onClick={open}>
        {wallets ? 'Move money' : `Keep part in ${NAMES[other]}`}
      </button>
      {error && !view && <span className="form-error" role="alert">{error}</span>}
      <Dialog
        open={!!view} onClose={close} title={`Paper money in dollars and euro`}
        actions={(
          <>
            <button type="button" className="btn btn--quiet" onClick={close}>Cancel</button>
            <button type="button" className="btn btn--solid" disabled={!ready || working}
              onClick={() => run(() => api.post('/api/paper-wallets/move', { into, amount }), close)}>Move</button>
          </>
        )}
      >
        {view && (
          <>
            {view.wallets && (
              <div className="seg" role="radiogroup" aria-label="Which way">
                {[true, false].map((v) => {
                  const w = wayOf(view, v)
                  return <button key={w.from} type="button" role="radio" aria-checked={into === v} onClick={() => { setInto(v); setText('') }}>{NAMES[w.from]} to {NAMES[w.to]}</button>
                })}
              </div>
            )}
            <label className="field">
              <span>Amount in {NAMES[way.from]} ({amountIn(way.free, way.from)} free)</span>
              <input type="text" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={tooMuch} />
            </label>
            <div className="pwallets__picks">
              {[['25%', 0.25], ['50%', 0.5], ['All', 1]].map(([label, share]) => (
                <button key={label} type="button" className="btn btn--small" onClick={() => setText(String(partOf(way.free, share)))}>{label}</button>
              ))}
            </div>
            {view.rate
              ? <p className="group__hint">{amount !== null && !tooMuch ? `Becomes ${amountIn(way.worth(amount), way.to)}. ` : ''}1 € = {localNumber(dollarsPerEuro(view), { maximumFractionDigits: 4 })} $ ({view.day ? `ECB rate of ${view.day}` : 'demo rate'}), no cost for moving.</p>
              : <p className="form-error" role="alert">No exchange rate now{view.error ? ` (${view.error})` : ''}. Try again in a few minutes.</p>}
            {tooMuch && <p className="form-error" role="alert">At most {amountIn(way.free, way.from)} is free.</p>}
            <p className="group__hint">
              Each paper asset is then bought from the cash of its own currency, with its size worked out on that currency's
              money. The daily loss and drawdown limits still look at the whole account. Positions already open stay as they are.
              Real money is not touched.
            </p>
            {view.wallets && (
              <button type="button" className="linklike" disabled={working} onClick={() => run(() => api.post('/api/paper-wallets/close'), close)}>
                Go back to one cash in {NAMES[view.account]}
              </button>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
          </>
        )}
      </Dialog>
    </div>
  )
}
