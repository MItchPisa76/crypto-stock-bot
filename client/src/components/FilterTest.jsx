import { useState } from 'react'
import { api } from '../api.js'
import { day, pct } from '../format.js'

const n2 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : Number(v).toFixed(2))
const VERDICT_CLASS = { helps: 'verdict--helps', hurts: 'verdict--hurts', 'no clear effect': 'verdict--none' }
const VERDICT_TEXT = { helps: 'Helps', hurts: 'Hurts', 'no clear effect': 'No clear effect' }
const STRATS = [['', 'The one in use'], ['crossover', 'Follow the trend'], ['breakout', 'Breakout'], ['dip', 'Buy the dip'], ['all', 'All three (slower)']]

function Row({ label, m, children }) {
  return (
    <tr>
      <td>{label}</td>
      <td className={`num ${m?.totalReturnPct > 0 ? 'gain' : m?.totalReturnPct < 0 ? 'loss' : ''}`}>{m ? pct(m.totalReturnPct, 1, true) : '–'}</td>
      <td className="num">{m ? pct(m.maxDrawdownPct, 1) : '–'}</td>
      <td className="num">{m?.trades ?? '–'}</td>
      <td className="num">{m ? pct(m.winRatePct, 0) : '–'}</td>
      <td className="num">{n2(m?.sharpe)}</td>
      {children}
    </tr>
  )
}

const HEAD = <thead><tr><th>Filter</th><th className="num">Return</th><th className="num">Worst drop</th><th className="num">Trades</th><th className="num">Won</th><th className="num">Sharpe</th><th>Verdict</th></tr></thead>

function Table({ title, rows }) {
  return (
    <div className="tablewrap">
      <table className="ftable">
        <caption style={{ textAlign: 'left', fontWeight: 700, padding: '6px 0' }}>{title}</caption>
        {HEAD}
        <tbody>{rows}</tbody>
      </table>
    </div>
  )
}

function Group({ title, rows, few, open = true }) {
  if (!rows?.length) return null
  return (
    <details className="tablewrap" open={open}>
      <summary style={{ fontWeight: 700, padding: '6px 0', cursor: 'pointer' }}>{title}</summary>
      <table>
        <thead><tr><th /><th className="num">Days or candles</th><th className="num">Average</th><th className="num">Volatility</th><th /></tr></thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.key} className={g.few ? 'muted' : ''}>
              <td>{g.key}</td><td className="num">{g.n}</td><td className="num">{pct(g.meanPct, 3, true)}</td><td className="num">{pct(g.volPct, 2)}</td><td>{g.few ? few : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

/** Each strategy with and without each calendar or event filter, walk-forward and the descriptive report. */
export default function FilterTest({ asset, pair }) {
  const [strategy, setStrategy] = useState('')
  const [running, setRunning] = useState(false)
  const [r, setR] = useState(null)
  const [error, setError] = useState('')
  const run = async () => {
    setError(''); setRunning(true)
    try { setR(await api.post('/api/compare/filters', { id: asset, days: 730, strategy })) } catch (e) { setError(e.message || 'The test failed.') } finally { setRunning(false) }
  }
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="compare">
        <div>
          <strong>Test calendar and event filters on {pair}</strong>
          <div className="group__hint" style={{ margin: '4px 0 0' }}>Two years of past prices, with fees and slippage: each filter on its own against no filter, a check of whether the difference could be luck, and a walk-forward test on unseen periods. Takes up to a minute.</div>
        </div>
        <label className="group__hint">Strategy{' '}
          <select value={strategy} onChange={(e) => setStrategy(e.target.value)}>{STRATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <button className="btn btn--solid" disabled={running || !asset} onClick={run}>{running ? 'Testing…' : 'Test filters'}</button>
      </div>
      {error && <div className="loss" role="alert" style={{ fontWeight: 600 }}>{error}</div>}
      {r && (
        <>
          <p className="group__hint">{r.asset}, {r.timeframe} candles, {day(r.study.from)} to {day(r.study.to)}. A filter only "helps" when the trades it removes were clearly worse than the ones it keeps (less than a 5% chance of luck) and the Sharpe ratio goes up. With fewer than 30 trades, or fewer than 10 trades changed, any difference is treated as noise.</p>
          {r.warnings?.length > 0 && <ul className="notes">{r.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
          {r.study.rows.map((row) => (
            <div key={row.strategy} style={{ display: 'grid', gap: 8 }}>
              {row.halted && <ul className="notes"><li>The risk manager halted trading in the run without a filter ({row.halted}), so later periods have no trades.</li></ul>}
              <Table
                title={`${row.label}: with and without each filter`}
                rows={[
                  <Row key="none" label="No filter" m={row.plain}><td /></Row>,
                  ...row.variants.map((v) => (
                    <Row key={v.id} label={v.label} m={v.metrics}>
                      <td className="verdict">
                        <span className={VERDICT_CLASS[v.verdict]}>{VERDICT_TEXT[v.verdict]}</span>
                        <div className="group__hint" style={{ fontSize: 12.5 }}>{v.text.replace(/^(Helps|Hurts|No clear effect): /, '')}{v.blocked ? ` ${v.blocked} buys blocked.` : ''}{v.missing ? ` ${v.missing.text}` : ''}</div>
                      </td>
                    </Row>
                  )),
                ]}
              />
              {r.walk?.[row.strategy] && (() => {
                const w = r.walk[row.strategy]
                return (
                  <>
                    <Table
                      title={`${row.label}: walk-forward, unseen periods only (${w.folds.length} periods)`}
                      rows={[
                        <Row key="c" label="Filter picked on the period before" m={w.oos}><td>{Object.entries(w.choices).map(([k, n]) => `${k === 'none' ? 'no filter' : k} ×${n}`).join(', ')}</td></Row>,
                        <Row key="p" label="No filter, same periods" m={w.oosPlain}><td /></Row>,
                      ]}
                    />
                  </>
                )
              })()}
            </div>
          ))}
          <h3 className="group__title">Average return and volatility</h3>
          <p className="group__hint">{r.seasonality.note} Days are counted in the market's time ({r.seasonality.marketTz}), hours in your time ({r.seasonality.tz}).</p>
          <Group title="By weekday (market time)" rows={r.seasonality.weekdayMarket} few="Too few to tell" />
          <Group title="By weekday (your time)" rows={r.seasonality.weekdayLocal} few="Too few to tell" />
          <Group title="By hour (your time)" rows={r.seasonality.hour} few="Too few to tell" open={false} />
          <Group title="Around the month end" rows={r.seasonality.monthEnd} few="Too few to tell" />
          {r.seasonality.holidays ? <Group title="Around holidays" rows={r.seasonality.holidays} few="Too few to tell" /> : <p className="group__hint">Around holidays: crypto has no holidays.</p>}
          {r.seasonality.events ? <Group title="Around events" rows={r.seasonality.events} few="Too few to tell" /> : <p className="group__hint">Around events: no event file loaded.</p>}
        </>
      )}
    </div>
  )
}
