/**
 * The saved comparisons under the Backtest tab's comparison (place 'backtest-history'): one row per strategy of each
 * run, with its date and time, the options it ran with and its result. Filter by asset and strategy, sort, delete.
 * Props: latest = the comparison just shown (a new one reloads the list).
 */
import { useEffect, useMemo, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { clock, day, pct } from '../../../../client/src/format.js'
import { choicesOf, filterRows, flatRows, signalsText, sortRows, SORTS } from './rows.js'
import './history.css'

const n2 = (v) => (v === null || v === undefined ? '–' : Number(v).toFixed(2))
const tone = (v) => (v > 0 ? 'gain' : v < 0 ? 'loss' : '')
const pctOr = (v, sign) => (v === null || v === undefined ? '–' : pct(v, 1, sign))

export default function HistoryPanel({ latest }) {
  const [runs, setRuns] = useState(null)
  const [error, setError] = useState('')
  const [asset, setAsset] = useState('')
  const [strategy, setStrategy] = useState('')
  const [sort, setSort] = useState('newest')

  const load = () => api.get('/api/backtest-history').then((d) => { setRuns(d.runs || []); setError('') }).catch((e) => setError(e.message))
  useEffect(() => { load() }, [latest])

  const all = useMemo(() => flatRows(runs || []), [runs])
  const shown = useMemo(() => sortRows(filterRows(all, { asset, strategy }), sort), [all, asset, strategy, sort])

  const remove = async (body, question) => {
    if (!window.confirm(question)) return
    try { await api.post('/api/backtest-history/delete', body); load() } catch (e) { setError(e.message) }
  }

  if (runs === null) return error ? <p className="loss">{error}</p> : null
  return (
    <section className="bthist">
      <div className="bthist__head">
        <div>
          <h3 className="group__title" style={{ margin: 0 }}>Backtest history</h3>
          <p className="group__hint" style={{ margin: '4px 0 0' }}>
            Every comparison is kept here with its date and time and the options each strategy ran with (only those changed from the defaults), so you can compare runs. Results are on the past prices of that day.
          </p>
        </div>
        {runs.length > 0 && <button className="btn btn--small" onClick={() => remove({ all: true }, 'Delete every saved comparison?')}>Delete all</button>}
      </div>
      {error && <p className="loss" role="alert">{error}</p>}
      {runs.length === 0 ? <p className="group__hint">No comparison saved yet: press Compare strategies above.</p> : (
        <>
          <div className="bthist__filters">
            <label>Asset <select value={asset} onChange={(e) => setAsset(e.target.value)}>
              <option value="">All</option>
              {choicesOf(all, 'asset').map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select></label>
            <label>Strategy <select value={strategy} onChange={(e) => setStrategy(e.target.value)}>
              <option value="">All</option>
              {choicesOf(all, 'name', 'label').map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select></label>
            <label>Order <select value={sort} onChange={(e) => setSort(e.target.value)}>
              {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select></label>
            <span className="group__hint">{shown.length} of {all.length} results, {runs.length} comparisons</span>
          </div>
          <div className="tablewrap">
            <table className="bthist__table">
              <thead><tr>
                <th>When</th><th>Asset</th><th>Strategy</th><th>Options</th>
                <th className="num">Return</th><th className="num">Recent third</th><th className="num">Worst drop</th>
                <th className="num">Trades</th><th className="num">Won</th><th className="num">Sharpe</th><th />
              </tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.key}>
                    <td className="bthist__when">{day(r.at)} {clock(r.at)}</td>
                    <td>{r.asset}<div className="bthist__sub">{r.timeframe}{r.days ? `, ${r.days} days` : ''}</div></td>
                    <td>
                      {r.label}
                      {r.best && <span className="chip chip--gain bthist__chip">Best</span>}
                      {r.inUse && <span className="chip bthist__chip">In use</span>}
                    </td>
                    <td className="bthist__opts">
                      {r.options}
                      <div className="bthist__sub">{r.risk}</div>
                      {signalsText(r.signals) && <div className="bthist__sub">Ended by signals: {signalsText(r.signals)}</div>}
                    </td>
                    <td className={`num ${tone(r.returnPct)}`}>{pctOr(r.returnPct, true)}</td>
                    <td className={`num ${tone(r.recentPct)}`}>{pctOr(r.recentPct, true)}</td>
                    <td className="num">{pctOr(r.drawdownPct)}</td>
                    <td className="num">{r.trades}</td>
                    <td className="num">{r.winRatePct === null ? '–' : pct(r.winRatePct, 0)}</td>
                    <td className="num">{n2(r.sharpe)}</td>
                    <td><button className="btn btn--small" title="Delete this whole comparison (every strategy of it)" onClick={() => remove({ ids: [r.runId] }, `Delete the comparison of ${day(r.at)} {clock(r.at)}?`)}>Delete</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
