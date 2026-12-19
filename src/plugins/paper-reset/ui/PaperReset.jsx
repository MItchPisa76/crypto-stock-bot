import { useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { Dialog } from '../../../../client/src/components/Controls.jsx'
import { localTime, usd } from '../../../../client/src/format.js'

/**
 * Buttons of the paper-reset plugin: reset the statistics, or start a fresh paper account.
 * Shown only when the plugin is on (status.paperReset exists). Each asks to confirm first.
 */
export default function PaperReset({ status, busy, onToast }) {
  const [ask, setAsk] = useState(null) // 'stats' | 'fresh' | null
  const [working, setWorking] = useState(false)
  if (!status?.paperReset) return null
  const since = status.paperReset.statsSince
  const open = status.openPositions || 0

  const run = async () => {
    setWorking(true)
    try {
      if (ask === 'stats') {
        await api.post('/api/paper/reset-stats')
        onToast?.({ text: 'Paper statistics reset: they count from now on' })
      } else {
        const r = await api.post('/api/paper/fresh-account')
        onToast?.({ text: `Fresh paper account started${r.closed ? ` (${r.closed} ${r.closed === 1 ? 'position' : 'positions'} closed)` : ''}` })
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
        <button type="button" className="btn btn--small btn--loss" disabled={busy} onClick={() => setAsk('fresh')}>Start a fresh paper account</button>
      </div>
      <Dialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        title={ask === 'fresh' ? 'Start a fresh paper account?' : 'Reset the statistics?'}
        actions={(
          <>
            <button type="button" className="btn btn--quiet" onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" className={`btn ${ask === 'fresh' ? 'btn--loss' : 'btn--solid'}`} disabled={working} onClick={run}>
              {ask === 'fresh' ? 'Start fresh' : 'Reset statistics'}
            </button>
          </>
        )}
      >
        {ask === 'fresh' ? (
          <p>
            {open ? `The ${open} open paper ${open === 1 ? 'position is' : 'positions are'} closed, cash` : 'Cash'} goes back
            to {usd(status.startingEquity)}, and the paper trades and the chart are cleared.
            The old account is backed up. Real money is not touched, and a halt stays until you resume.
          </p>
        ) : (
          <p>
            Trades, win rate, realized profit and fees count from now on, and the account-value chart starts again.
            Cash, open positions and the trades list stay as they are.
          </p>
        )}
      </Dialog>
    </>
  )
}
