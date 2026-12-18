/**
 * The Taxes tab: one tax year of the bot's closed trades under Italian rules (GET /api/taxes). Read only:
 * the categories and rates are changed in the plugin's Settings on the Plugins tab. An estimate, with the rule
 * and the law behind each figure, the trades it could not count and why, and the points not settled.
 */
import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { dateTime, money, splitId } from '../../../../client/src/format.js'
import './taxes.css'

const eur = (v) => (v === null || v === undefined ? '–' : `${v < 0 ? '−' : ''}${money(Math.abs(v))} €`)

function Baskets({ report, rules }) {
  if (!report.baskets.length) return <p className="taxes__empty">No closed trades counted in {report.year}.</p>
  return (
    <table className="taxes__table">
      <thead><tr><th>Basket</th><th>Trades</th><th>Gains</th><th>Losses</th><th>Net</th><th>Rate</th><th>Tax</th><th>Where it goes</th></tr></thead>
      <tbody>
        {report.baskets.map((b) => (
          <tr key={b.id}>
            <th>{b.label}</th>
            <td>{b.count}</td>
            <td>{eur(b.gains)}</td>
            <td>{eur(b.losses)}</td>
            <td>{eur(b.net)}{b.lossToCarry > 0 && <div className="taxes__hint">loss to declare: usable in the next 4 years</div>}</td>
            <td>{b.rate === null ? '–' : `${b.rate}%`}</td>
            <td><b>{eur(b.tax)}</b></td>
            <td>{b.forms.join('; ')}</td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><th colSpan={6}>Estimated tax for {report.year}</th><td><b>{eur(report.tax)}</b></td><td>paid with the balance (saldo) due in June of the next year</td></tr></tfoot>
    </table>
  )
}

function Lots({ lots, rules, title, why }) {
  if (!lots.length) return null
  return (
    <details className="taxes__fold">
      <summary>{title} ({lots.length})</summary>
      <table className="taxes__table">
        <thead><tr><th>Asset</th><th>Category</th><th>Bought</th><th>Sold</th><th>Currency</th><th>{why ? 'Why not counted' : 'Gain in euro'}</th></tr></thead>
        <tbody>
          {lots.map((l, i) => (
            <tr key={`${l.id}-${l.closedAt}-${i}`}>
              <th>{splitId(l.id).symbol}</th>
              <td>{rules.categories[l.category]?.label}</td>
              <td>{l.openedAt ? dateTime(l.openedAt) : '–'}</td>
              <td>{dateTime(l.closedAt)}</td>
              <td>{l.ccy}{l.notes?.length ? <div className="taxes__hint">{l.notes.join('; ')}</div> : null}</td>
              <td>{why ? l.why : eur(Math.round(l.gainEur * 100) / 100)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

export default function TaxesTab() {
  const [money_, setMoney] = useState('real')
  const [year, setYear] = useState(null)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let alive = true
    const q = new URLSearchParams({ money: money_, ...(year ? { year } : {}) })
    api.get(`/api/taxes?${q}`).then((r) => { if (alive) { setData(r); setError(null) } }).catch((e) => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [money_, year])
  if (error) return <p className="taxes__empty">{error}</p>
  if (!data) return <p className="taxes__empty">Loading the tax figures…</p>
  const { report, rules } = data
  return (
    <section className="taxes">
      <p className="taxes__warn">
        An estimate for a private person resident in Italy who declares the trades on their own (regime dichiarativo), checked against the law on {rules.checked}.
        It files and pays nothing: check it with a commercialista or CAF before the return.
      </p>
      <div className="taxes__bar">
        <label>Year <select value={report.year} onChange={(e) => setYear(e.target.value)}>
          {data.years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select></label>
        <div className="taxes__switch">
          <button className={`btn btn--small${money_ === 'real' ? ' btn--solid' : ''}`} aria-pressed={money_ === 'real'} onClick={() => setMoney('real')}>Real money</button>
          {data.includePaper && <button className={`btn btn--small${money_ === 'paper' ? ' btn--solid' : ''}`} aria-pressed={money_ === 'paper'} onClick={() => setMoney('paper')}>Paper (what-if)</button>}
        </div>
      </div>
      <Baskets report={report} rules={rules} />
      {report.notes.map((n) => <p key={n} className="taxes__hint">{n}</p>)}
      <Lots lots={report.lots} rules={rules} title="Trades counted" />
      <Lots lots={report.excluded} rules={rules} title="Trades not counted" why />
      <details className="taxes__fold">
        <summary>How it is worked out</summary>
        <ul className="taxes__list">
          <li>Each sale is one trade: proceeds after the sell fee, less the cost with the buy fee, in euro.</li>
          <li>Foreign-currency trades: the cost at the euro rate of the buy day, the proceeds at the rate of the sell day (Italian calendar days). A trade without a rate is listed under "Trades not counted", never guessed.</li>
          <li>Gains and losses are netted within a basket in the same year. A net loss gives no tax and can reduce gains of the same basket in the next 4 years.</li>
          <li>ETF gains are taxed on their own (redditi di capitale): ETF losses go with the other financial losses and cannot reduce them.</li>
          <li>The tax year is the year of the sale, in Italian time.</li>
        </ul>
      </details>
      <details className="taxes__fold">
        <summary>Points not settled ({rules.openPoints.length})</summary>
        <ul className="taxes__list">
          {rules.openPoints.map((p) => <li key={p.id}>{p.text} <a href={rules.sources[p.source].url} target="_blank" rel="noreferrer">Source</a></li>)}
        </ul>
      </details>
      <details className="taxes__fold">
        <summary>Sources</summary>
        <ul className="taxes__list">
          {Object.entries(rules.sources).map(([id, s]) => <li key={id}><a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></li>)}
        </ul>
      </details>
    </section>
  )
}
