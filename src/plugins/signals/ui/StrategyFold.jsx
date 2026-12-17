/**
 * The fold-down under an asset's strategy in the assets list (place 'strategy-fold' in core Watchlist.jsx): each
 * position signal with the reaction this asset uses now, and under it what the signal did in the asset's closed
 * trades (pure helpers in foldStats.js). Read only: the values are changed under the chart, on the Strategies tab
 * or in this plugin's Settings. Mounted only while the fold is open, so it asks the server only then.
 */
import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { dateTime, signedIn, tone } from '../../../../client/src/format.js'
import { signalRows, statsText } from './foldStats.js'
import './signals.css'

export default function StrategyFold({ assetId, strategy, status, trades = [], onToast }) {
  const [values, setValues] = useState(null)
  const name = strategy?.name
  useEffect(() => {
    let gone = false
    api.get('/api/strategies')
      .then((d) => { if (!gone) setValues(d.assets?.find((a) => a.id === assetId)?.values || {}) })
      .catch((e) => onToast?.({ text: e.message, error: true }))
    return () => { gone = true }
  }, [assetId, name, onToast])

  if (!values) return <p className="sigfold__wait">Loading the signals…</p>
  const position = (status?.positions || []).find((p) => p.symbol === assetId) || null
  const rows = signalRows({ assetId, values, trades, position })
  return (
    <ul className="sigfold" aria-label={`Signals of ${strategy?.label || 'the strategy'}`}>
      {rows.map((r) => (
        <li key={r.id} className={`sigfold__item${r.on ? '' : ' sigfold__item--off'}`}>
          <div className="sigfold__head">
            <span className="sigfold__name">{r.label}</span>
            <span className="sigfold__reaction">{r.reaction}</span>
          </div>
          {r.on && r.details.length > 0 && <div className="sigfold__details">{r.details.join(' · ')}</div>}
          {(r.on || r.stats.trades > 0) && (
            <div className="sigfold__stats">
              {statsText(r.stats)}
              {r.stats.net !== null && <> · <span className={tone(r.stats.net)}>{signedIn(r.stats.net, assetId, r.stats.ccy)}</span></>}
              {r.stats.last && <> · last {dateTime(r.stats.last)}</>}
            </div>
          )}
          {r.now && <div className="sigfold__now">{r.now}</div>}
        </li>
      ))}
    </ul>
  )
}
