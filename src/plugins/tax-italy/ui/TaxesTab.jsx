/**
 * The Taxes tab: one tax year of the bot's closed trades under Italian rules (GET /api/taxes). Read only:
 * the categories and rates are changed in the plugin's Settings on the Plugins tab. An estimate, with the rule
 * and the law behind each figure, the trades it could not count and why, and the points not settled.
 */
import { useEffect, useState } from 'react'
import { api, getToken } from '../../../../client/src/api.js'
import { dateTime, localNumber, splitId } from '../../../../client/src/format.js'
import DutiesPanel from './DutiesPanel.jsx'
import AfterTaxPanel from './AfterTaxPanel.jsx'
import { saleKey, sharesByKey, savedText } from './afterTaxText.js'
import { eur, fileNameOf } from './dutyText.js'
import './taxes.css'

/** Save a CSV of the year (GET /api/taxes/export, with the dashboard token like every other request). */
async function downloadCsv(query) {
  const token = getToken()
  const res = await fetch(`/api/taxes/export?${query}`, { headers: token ? { 'X-Auth-Token': token } : {} })
  if (!res.ok) {
    let message = `Download failed (${res.status})`
    try { message = (await res.json()).error || message } catch { /* not JSON */ }
    throw new Error(message)
  }
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = fileNameOf(res.headers.get('Content-Disposition'))
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Baskets({ report, rules }) {
  if (!report.baskets.length) return <p className="taxes__empty">No closed trades counted in {report.year}.</p>
  return (
    <table className="taxes__table">
      <thead><tr><th>Basket</th><th>Trades</th><th>Gains</th><th>Losses</th><th>Net</th><th>Earlier losses used</th><th>Taxable</th><th>Rate</th><th>Tax</th><th>Where it goes</th></tr></thead>
      <tbody>
        {report.baskets.map((b) => (
          <tr key={b.id}>
            <th>{b.label}</th>
            <td>{b.count}</td>
            <td>{eur(b.gains)}</td>
            <td>{eur(b.losses)}</td>
            <td>{eur(b.net)}{b.lossToCarry > 0 && <div className="taxes__hint">loss to declare: usable in the next 4 years</div>}</td>
            <td>{b.used?.length ? <>{eur(-b.used.reduce((s, u) => s + u.amount, 0))}<div className="taxes__hint">{b.used.map((u) => `${eur(u.amount)} from ${u.from}`).join(', ')}</div></> : '–'}</td>
            <td>{eur(b.taxable)}</td>
            <td>{b.rate === null ? '–' : `${b.rate}%`}</td>
            <td><b>{eur(b.tax)}</b></td>
            <td>{b.forms.join('; ')}</td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><th colSpan={8}>Estimated tax for {report.year}</th><td><b>{eur(report.tax)}</b></td><td>paid with the balance (saldo) due in June of the next year</td></tr></tfoot>
    </table>
  )
}

const FOUR = { minimumFractionDigits: 4, maximumFractionDigits: 4 }

/** "buy: 1 USD = 0.9200 € (rate of 2026-04-02)": the ECB rate a lot used, with its day when it is not the trade's. */
function RateText({ label, r, ccy }) {
  if (!r) return null
  return <div className="taxes__hint">{label}: 1 {ccy} = {localNumber(r.rate, FOUR)} €{r.day !== r.asked ? ` (rate of ${r.day})` : ''}</div>
}

/** Where the exchange rates come from, how far they go, and "Update the rates now". */
function RatesLine({ rates, onUpdate, busy }) {
  if (!rates) return null
  const ranges = Object.entries(rates.covered || {}).map(([c, r]) => `${c} ${r.from} to ${r.to}`)
  return (
    <div className="taxes__ratesline">
      <span>
        Exchange rates: {rates.source}
        {rates.fetchedAt ? `, downloaded ${dateTime(rates.fetchedAt)}` : ', none downloaded yet'}
        {ranges.length ? ` (${ranges.join('; ')})` : ''}.
      </span>
      {rates.off
        ? <span className="taxes__hint">{rates.off}.</span>
        : <button className="btn btn--small" disabled={busy || rates.updating} onClick={onUpdate}>{rates.updating || busy ? 'Downloading…' : 'Update the rates now'}</button>}
      {rates.error && <span className="taxes__error">{rates.error}</span>}
    </div>
  )
}

/** The losses still usable after this year, the last year for each, and those that ran out at its start. */
function LossesLeft({ report, rules }) {
  const left = report.lossesLeft || []
  const gone = report.expired || []
  if (!left.length && !gone.length) return null
  const name = (id) => rules.baskets[id]?.label || id
  return (
    <details className="taxes__fold" open>
      <summary>Losses carried forward ({left.length})</summary>
      <table className="taxes__table">
        <thead><tr><th>Basket</th><th>Loss of</th><th>Left</th><th>Usable until</th></tr></thead>
        <tbody>
          {left.map((l) => (
            <tr key={`${l.basket}-${l.from}`}>
              <th>{name(l.basket)}</th><td>{l.from}</td><td>{eur(l.left)}</td>
              <td>{l.until}{l.until === report.year && <div className="taxes__hint">last year: lost if not used now</div>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {gone.map((g) => <p key={`${g.basket}-${g.from}`} className="taxes__hint">{eur(g.left)} of {name(g.basket)} losses from {g.from} ran out at the start of {report.year} (4 years).</p>)}
      <p className="taxes__hint">A loss counts only if it was declared in the return of the year it was made (quadro RT). Losses declared before the bot started go in the plugin's Settings.</p>
    </details>
  )
}

/** The after-tax cells of a counted sale: its part of the tax and what is left (afterTax.js taxShares). */
function ShareCells({ s }) {
  if (!s) return <><td>–</td><td>–</td></>
  const saved = savedText(s.taxSaved, eur)
  return (
    <>
      <td>{s.taxShare === null ? '–' : eur(s.taxShare)}{saved && <div className="taxes__hint">{saved}</div>}</td>
      <td>{eur(s.afterTax)}</td>
    </>
  )
}

function Lots({ lots, rules, title, why, shares }) {
  if (!lots.length) return null
  return (
    <details className="taxes__fold">
      <summary>{title} ({lots.length})</summary>
      <table className="taxes__table">
        <thead><tr><th>Asset</th><th>Category</th><th>Opened</th><th>Closed</th><th>Currency</th><th>{why ? 'Why not counted' : 'Gain in euro'}</th>{shares && <><th>Tax share</th><th>After tax</th></>}</tr></thead>
        <tbody>
          {lots.map((l, i) => (
            <tr key={`${l.id}-${l.closedAt}-${i}`}>
              <th>{splitId(l.id).symbol}</th>
              <td>{rules.categories[l.category]?.label}</td>
              <td>{l.openedAt ? dateTime(l.openedAt) : '–'}</td>
              <td>{dateTime(l.closedAt)}</td>
              <td>
                {l.ccy}{l.notes?.length ? <div className="taxes__hint">{l.notes.join('; ')}</div> : null}
                <RateText label="buy" r={l.buyRate} ccy={l.ccy} />
                <RateText label="sell" r={l.sellRate} ccy={l.ccy} />
              </td>
              <td>{why ? l.why : eur(Math.round(l.gainEur * 100) / 100)}</td>
              {shares && <ShareCells s={shares[saleKey(l)]} />}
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
  const [reload, setReload] = useState(0)
  const [updating, setUpdating] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState(null)
  useEffect(() => {
    let alive = true
    const q = new URLSearchParams({ money: money_, ...(year ? { year } : {}) })
    api.get(`/api/taxes?${q}`).then((r) => { if (alive) { setData(r); setError(null) } }).catch((e) => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [money_, year, reload])
  // a download started in the background: read the figures again once it is done
  useEffect(() => {
    if (!data?.exchangeRates?.updating) return undefined
    const id = setTimeout(() => setReload((n) => n + 1), 3000)
    return () => clearTimeout(id)
  }, [data])
  const updateRates = async () => {
    setUpdating(true)
    try { await api.post('/api/taxes/rates', {}) } catch { /* the error is in the rates line after the reload */ }
    setUpdating(false)
    setReload((n) => n + 1)
  }
  const download = async (part) => {
    setDownloading(true)
    setDownloadError(null)
    try { await downloadCsv(new URLSearchParams({ money: money_, part, year: data.report.year })) } catch (e) { setDownloadError(e.message) }
    setDownloading(false)
  }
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
      <RatesLine rates={data.exchangeRates} onUpdate={updateRates} busy={updating} />
      <Baskets report={report} rules={rules} />
      {report.notes.map((n) => <p key={n} className="taxes__hint">{n}</p>)}
      <LossesLeft report={report} rules={rules} />
      <AfterTaxPanel afterTax={data.afterTax} money={money_} />
      <Lots lots={report.lots} rules={rules} title="Trades counted" shares={sharesByKey(data.afterTax?.sales)} />
      <Lots lots={report.excluded} rules={rules} title="Trades not counted" why />
      {data.duties
        ? <DutiesPanel duties={data.duties} rules={rules} onDownload={download} downloading={downloading} />
        : <div className="taxes__ratesline"><button className="btn btn--small" disabled={downloading} onClick={() => download('trades')}>Download the sales (CSV)</button></div>}
      {downloadError && <p className="taxes__error">{downloadError}</p>}
      <details className="taxes__fold">
        <summary>How it is worked out</summary>
        <ul className="taxes__list">
          <li>Each sale is one trade: proceeds after the sell fee, less the cost with the buy fee, in euro.</li>
          <li>Foreign-currency trades: the cost at the euro rate of the buy day, the proceeds at the rate of the sell day (Italian calendar days), from the ECB reference rates. A day without a rate (weekend, TARGET holiday) takes the nearest earlier day, as TUIR art. 9 says. A trade without a rate (not downloaded yet, or today before the ECB has published) is listed under "Trades not counted", never guessed.</li>
          <li>Gains and losses are netted within a basket in the same year. A net loss gives no tax and reduces gains of the same basket in the next 4 years, the oldest loss first (TUIR art. 68 c. 5; crypto c. 9-bis). Real money only: losses from earlier returns are set in the plugin's Settings.</li>
          <li>ETF gains are taxed on their own (redditi di capitale): ETF losses go with the other financial losses and cannot reduce them.</li>
          <li>The tax year is the year of the sale, in Italian time.</li>
          <li>After tax: the profit before tax less the income tax and the year-end duties to pay. Each sale's part of the tax is its basket's tax shared among the basket's winning sales by their gains, so the parts add up to the tax; a losing sale pays none and lowers the tax of its basket. In the running year the open positions are also shown as if sold now: the extra tax is the year's tax with those sales less the tax without them.</li>
          <li>Held abroad: IVAFE is 0.2% a year of the value of financial products at a foreign platform (0.4% in a tax haven, from 2024), and the crypto tax (IVCA) 0.2% of the value of crypto-assets (from 2023). The value is the one at 31 December, or at the sale when sold earlier, times your share, in proportion to the days held (both the buy and the sale day count). A foreign current account pays a flat 34.20 € a year when its average balance is over 5,000 €. A platform marked as an Italian intermediary is left out: it charges the stamp duty itself. Values in a foreign currency are at the monthly average rate of their month, as quadro RW asks, and a year's IVAFE or crypto tax of 12 € or less is not paid. CFDs and forex positions are listed in quadro RW for the monitoring only, unless the setting counts their IVAFE.</li>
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
