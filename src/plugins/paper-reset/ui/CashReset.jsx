import { useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { Dialog } from '../../../../client/src/components/Controls.jsx'
import { accountCurrency, currencySign, money } from '../../../../client/src/format.js'
import { AMOUNT_HINTS, amountOf } from './amount.js'
import { amountsOf, cashName, cashesOf, effects, firstForm } from './cashes.js'

/** Pick which currency's paper money starts again (or both) and with how much, and read what is deleted. */
export default function CashReset({ status, onClose, onToast }) {
  const own = accountCurrency()
  const wallets = cashesOf(status, own)
  const [form, setForm] = useState(() => firstForm(wallets))
  const [working, setWorking] = useState(false)
  const amounts = amountsOf(form)
  const picked = Object.keys(form).filter((c) => form[c].on)
  const change = (ccy, part) => setForm((f) => ({ ...f, [ccy]: { ...f[ccy], ...part } }))

  const run = async () => {
    setWorking(true)
    try {
      const r = await api.post('/api/paper/fresh-account', { amounts })
      const now = Object.entries(amounts).map(([c, n]) => `${money(n)} ${currencySign(c)}`).join(' and ')
      onToast?.({ text: `Paper cash started again with ${now}${r.closed ? ` (${r.closed} ${r.closed === 1 ? 'position' : 'positions'} closed)` : ''}` })
      onClose()
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    } finally {
      setWorking(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Reset which currency?"
      actions={(
        <>
          <button type="button" className="btn btn--quiet" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn--loss" disabled={working || !amounts} onClick={run}>
            {picked.length === 1 ? `Reset the ${cashName(picked[0])} cash` : picked.length ? 'Reset both' : 'Reset'}
          </button>
        </>
      )}
    >
      {wallets.map(({ ccy }) => {
        const f = form[ccy]
        const amount = amountOf(f.text)
        return (
          <fieldset key={ccy} className="reset-cash">
            <label className="reset-cash__pick">
              <input type="checkbox" checked={f.on} onChange={(e) => change(ccy, { on: e.target.checked })} />
              <strong>Reset the {cashName(ccy)} cash</strong>
            </label>
            {f.on && (
              <>
                <label className="field">
                  <span>Starts with ({currencySign(ccy)})</span>
                  <input
                    type="number" min="1" step="any" inputMode="decimal" value={f.text}
                    onChange={(e) => change(ccy, { text: e.target.value })} aria-invalid={amount === null}
                  />
                </label>
                <div className="reset-cash__hints">
                  {AMOUNT_HINTS.map((v) => (
                    <button key={v} type="button" className={`btn btn--small${amount === v ? ' btn--solid' : ''}`} onClick={() => change(ccy, { text: String(v) })}>
                      {money(v, 0)} {currencySign(ccy)}
                    </button>
                  ))}
                </div>
                {amount === null && <p className="group__hint">Type an amount from 1.</p>}
              </>
            )}
          </fieldset>
        )
      })}
      {picked.length ? (
        <ul className="reset-cash__effects">
          {effects(form, status.positions, own, !!status.wallets).map((e) => <li key={e.text}>{e.text}</li>)}
          <li>The old account is backed up. Real money is not touched, and a halt stays until you resume.</li>
        </ul>
      ) : <p className="group__hint">Pick at least one.</p>}
    </Dialog>
  )
}
