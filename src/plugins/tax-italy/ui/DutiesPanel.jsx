/**
 * The year-end duties on the Taxes tab (real money only): IVAFE and the crypto tax IVCA on what is held abroad,
 * one quadro RW line per holding (the bot's own and those entered in Settings), the holdings not counted and why,
 * and what is known about tax paid abroad. The figures come with GET /api/taxes (`duties`).
 */
import { eur, dutyName, heldText } from './dutyText.js'

function Lines({ duties }) {
  if (!duties.lines.length) return <p className="taxes__empty">Nothing held abroad in {duties.year}: no IVAFE or crypto tax.</p>
  return (
    <table className="taxes__table">
      <thead><tr><th>Holding</th><th>Duty</th><th>Country</th><th>Held</th><th>Value at the start</th><th>Value at the end</th><th>Rate</th><th>Amount</th><th>Quadro RW</th></tr></thead>
      <tbody>
        {duties.lines.map((l, i) => (
          <tr key={`${l.label}-${l.startDay || i}`}>
            <th>{l.label}{l.source === 'manual' && <div className="taxes__hint">entered by hand{l.sharePct !== 100 ? `, your share ${l.sharePct}%` : ''}</div>}</th>
            <td>{dutyName(l)}</td>
            <td>{l.country || <span className="taxes__error">set it in Settings</span>}</td>
            <td>{heldText(l)}{l.estimate && <div className="taxes__hint">estimate: held to 31 December at today's price</div>}</td>
            <td>{eur(l.startValue)}</td>
            <td>{eur(l.endValue)}</td>
            <td>{l.flat != null ? `${eur(l.flat)} a year` : `${l.ratePct}%`}</td>
            <td><b>{eur(l.amount)}</b>{l.notes?.map((n) => <div key={n} className="taxes__hint">{n}</div>)}</td>
            <td>{l.monitored ? `code ${l.code}` : 'not needed'}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr><th colSpan={7}>IVAFE {duties.year}</th><td><b>{eur(duties.ivafe)}</b></td><td /></tr>
        <tr><th colSpan={7}>Crypto tax (IVCA) {duties.year}</th><td><b>{eur(duties.ivca)}</b></td><td /></tr>
        <tr><th colSpan={7}>Year-end duties{duties.estimate ? ' (estimate)' : ''}</th><td><b>{eur(duties.total)}</b></td><td>paid with the income tax, in the return (quadro RW)</td></tr>
      </tfoot>
    </table>
  )
}

function NotCounted({ list }) {
  if (!list.length) return null
  return (
    <details className="taxes__fold">
      <summary>Holdings not counted ({list.length})</summary>
      <table className="taxes__table">
        <thead><tr><th>Holding</th><th>Held</th><th>Why not counted</th></tr></thead>
        <tbody>{list.map((l, i) => <tr key={`${l.label}-${i}`}><th>{l.label}</th><td>{heldText(l)}</td><td>{l.why}</td></tr>)}</tbody>
      </table>
    </details>
  )
}

export default function DutiesPanel({ duties, rules, onDownload, downloading }) {
  if (!duties) return null
  const codes = rules.rwCodes
  return (
    <section className="taxes__duties">
      <h3 className="group__title">Held abroad: IVAFE, crypto tax and quadro RW</h3>
      <p className="taxes__hint">
        What the bot held with real money at foreign platforms in {duties.year}, and what you entered in Settings under "Holdings outside the bot".
        Each duty is the rate on the value at 31 December (or at the sale), for the days held. Cash on a broker account is not known to the bot: add it in Settings.
      </p>
      {duties.pricesOff && <p className="taxes__hint">{duties.pricesOff}.</p>}
      {duties.pricesError && <p className="taxes__error">The 31 December prices could not be downloaded: {duties.pricesError}</p>}
      <Lines duties={duties} />
      <NotCounted list={duties.excluded} />
      {!duties.codesChecked && (
        <p className="taxes__hint">
          Quadro RW codes used: account {codes.kinds.account}, financial product {codes.kinds.product}, crypto-asset {codes.kinds.crypto}, ownership {codes.possession}.
          They are still to check in the instructions of the year: correct them in Settings if they differ. The country goes in as the Agenzia's code from the list in the instructions.
        </p>
      )}
      <div className="taxes__ratesline">
        <button className="btn btn--small" disabled={downloading} onClick={() => onDownload('trades')}>Download the sales (CSV)</button>
        <button className="btn btn--small" disabled={downloading} onClick={() => onDownload('holdings')}>Download the holdings (CSV)</button>
        <span className="taxes__hint">For a spreadsheet in Italian: fields split by ";" and decimal commas.</span>
      </div>
      <details className="taxes__fold">
        <summary>Tax paid abroad</summary>
        <ul className="taxes__list">
          {rules.foreignTax.map((f) => <li key={f.id}>{f.text} <a href={rules.sources[f.source].url} target="_blank" rel="noreferrer">Source</a></li>)}
        </ul>
      </details>
      {duties.lines.some((l) => l.source === 'bot') && <p className="taxes__hint">The bot's values are in euro at the ECB rate of their day; the 31 December prices are the closes of the platforms' daily candles.</p>}
    </section>
  )
}
