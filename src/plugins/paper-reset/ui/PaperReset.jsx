import { useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { Dialog } from '../../../../client/src/components/Controls.jsx'
import { localTime, usd } from '../../../../client/src/format.js'
import { AMOUNT_HINTS, amountOf } from './amount.js'
import CashReset from './CashReset.jsx'
import './reset.css'

/**
 * Buttons of the paper-reset plugin: reset the statistics, or start a fresh paper account.
 * Shown only when the plugin is on (status.paperReset exists). Each asks to confirm first.
 */
export default function PaperReset({ status, busy, onToast }) {
  const [ask, setAsk] = useState(null) // 'stats' | 'fresh' | 'cash' (by currency) | null
  const [working, setWorking] = useState(false)
  const [amountText, setAmountText] = useState('') // the fresh account's starting cash, as typed
  if (!status?.paperReset) return null
  const since = status.paperReset.statsSince
  const start = status.startingEquity // the cash a fresh account starts with now: the field starts from it
  const open = status.openPositions || 0
  const amount = amountOf(amountText)

  const askFresh = () => { setAmountText(start ? String(start) : ''); setAsk('fresh') }

  const run = async () => {
    setWorking(true)
    try {
      if (ask === 'stats') {
        await api.post('/api/paper/reset-stats')
        onToast?.({ text: 'Paper statistics reset: they count from now on' })
      } else {
        const r = await api.post('/api/paper/fresh-account', { amount })
        onToast?.({ text: `Fresh paper account started with ${usd(amount)}${r.closed ? ` (${r.closed} ${r.closed === 1 ? 'position' : 'positions'} closed)` : ''}` })
      }
      setAsk(null)
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    } finally {
      setWorking(false)
    }
  }

  return (
    <>
      <h3 className="group__title">Paper account</h3>
      <p className="group__hint">
        {since ? `Statistics counted since ${localTime(since)}. ` : ''}
        These change the paper account only. Real money is never touched.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '6px 0' }}>
        <button type="button" className="btn btn--small" disabled={busy} onClick={() => setAsk('stats')}>Reset statistics</button>
        {!status.wallets && <button type="button" className="btn btn--small btn--loss" disabled={busy} onClick={askFresh}>Start a fresh paper account</button>}
        {!status.currencyOff && <button type="button" className="btn btn--small btn--loss" disabled={busy} onClick={() => setAsk('cash')}>Reset by currency ($ / €)</button>}
      </div>
      <Dialog
        open={ask === 'stats' || ask === 'fresh'}
        onClose={() => setAsk(null)}
        title={ask === 'fresh' ? 'Start a fresh paper account?' : 'Reset the statistics?'}
        actions={(
          <>
            <button type="button" className="btn btn--quiet" onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" className={`btn ${ask === 'fresh' ? 'btn--loss' : 'btn--solid'}`} disabled={working || (ask === 'fresh' && amount === null)} onClick={run}>
              {ask === 'fresh' ? 'Start fresh' : 'Reset statistics'}
            </button>
          </>
        )}
      >
        {ask === 'fresh' ? (
          <>
            <label className="field">
              <span>Starting paper money</span>
              <input
                type="number" min="1" step="any" inputMode="decimal" value={amountText}
                onChange={(e) => setAmountText(e.target.value)} aria-invalid={amount === null}
              />
            </label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '6px 0 10px' }}>
              {AMOUNT_HINTS.map(v => (
                <button key={v} type="button" className={`btn btn--small${amount === v ? ' btn--solid' : ''}`} onClick={() => setAmountText(String(v))}>
                  {usd(v, 0)}
                </button>
              ))}
            </div>
            {amount === null && <p className="group__hint">Type an amount above 0.</p>}
            <p>
              {open ? `The ${open} open paper ${open === 1 ? 'position is' : 'positions are'} closed, cash` : 'Cash'} starts
              at {amount === null ? '…' : usd(amount)}, and the paper trades and the chart are cleared.
              The old account is backed up. Real money is not touched, and a halt stays until you resume.
            </p>
          </>
        ) : (
          <p>
            Trades, win rate, realized profit and fees count from now on, and the account-value chart starts again.
            Cash, open positions and the trades list stay as they are.
          </p>
        )}
      </Dialog>
      {ask === 'cash' && <CashReset status={status} onClose={() => setAsk(null)} onToast={onToast} />}
    </>
  )
}
