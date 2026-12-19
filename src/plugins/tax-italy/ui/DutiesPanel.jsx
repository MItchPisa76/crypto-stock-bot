/**
 * The year-end duties on the Taxes tab (real money only): IVAFE and the crypto tax IVCA on what is held abroad,
 * one quadro RW line per holding (the bot's own and those entered in Settings), the holdings not counted and why,
 * and what is known about tax paid abroad. The figures come with GET /api/taxes (`duties`).
 */
import { eur, dutyName, heldText } from './dutyText.js'

/** "not paid: 12 € or less" next to a total that is not paid. */
function PayNote({ total, pay, min }) {
  return total > 0 && !pay ? <span className="taxes__hint">not paid: {eur(min)} or less</span> : null
}

function Lines({ duties, codes }) {
  if (!duties.lines.length) return <p className="taxes__empty">Nothing held abroad in {duties.year}: no IVAFE or crypto tax.</p>
  return (
    <table className="taxes__table">
      <thead><tr><th>Holding</th><th>Duty</th><th>Country</th><th>Held</th><th>Value at the start</th><th>Value at the end</th><th>Rate</th><th>Amount</th><th>Quadro RW</th></tr></thead>
      <tbody>
        {duties.lines.map((l, i) => (
          <tr key={`${l.label}-${l.startDay || i}`}>
            <th>{l.label}{l.source === 'manual' && <div className="taxes__hint">entered by hand{l.sharePct !== 100 ? `, your share ${l.sharePct}%` : ''}</div>}</th>
            <td>{dutyName(l)}</td>
            <td>{l.country || (l.kind === 'crypto' ? <span className="taxes__hint">not needed for crypto</span> : <span className="taxes__error">set it in Settings</span>)}</td>
            <td>{heldText(l)}{l.estimate && <div className="taxes__hint">estimate: held to 31 December at today's price</div>}</td>
            <td>{eur(l.startValue)}</td>
            <td>{eur(l.endValue)}</td>
            <td>{l.flat != null ? `${eur(l.flat)} a year` : l.ratePct == null ? '–' : `${l.ratePct}%`}</td>
            <td><b>{eur(l.amount)}</b>{l.notes?.map((n) => <div key={n} className="taxes__hint">{n}</div>)}</td>
            <td>{l.monitored ? <>code {l.code}{!l.amount && <div className="taxes__hint">monitoring only (column 16)</div>}</> : 'not needed'}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr><th colSpan={7}>IVAFE {duties.year} (row RW6, F24 code {codes.ivafe})</th><td><b>{eur(duties.ivafe)}</b></td><td><PayNote total={duties.ivafe} pay={duties.pay.ivafe} min={duties.minPayment} /></td></tr>
        <tr><th colSpan={7}>Crypto tax {duties.year} (row RW8, F24 code {codes.ivca}; advances {codes.ivcaAdvances.join(' and ')})</th><td><b>{eur(duties.ivca)}</b></td><td><PayNote total={duties.ivca} pay={duties.pay.ivca} min={duties.minPayment} /></td></tr>
        <tr><th colSpan={7}>To pay{duties.estimate ? ' (estimate)' : ''}</th><td><b>{eur(duties.pay.total)}</b></td><td>with the income tax: balance in June, advances like the IRPEF ones</td></tr>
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
        Each duty is the rate on the value at 31 December (or at the sale), times your share, for the days held. Cash on a broker account is not known to the bot: add it in Settings.
      </p>
      {duties.pricesOff && <p className="taxes__hint">{duties.pricesOff}.</p>}
      {duties.pricesError && <p className="taxes__error">The 31 December prices could not be downloaded: {duties.pricesError}</p>}
      <Lines duties={duties} codes={rules.paymentCodes} />
      <NotCounted list={duties.excluded} />
      <p className="taxes__hint">
        Quadro RW codes from the instructions of Redditi PF 2026: current account {codes.kinds.account}, shares {codes.kinds.stock}, ETFs and ETCs {codes.kinds.fund}, CFDs and forex {codes.kinds.contract}, securities account {codes.kinds.product}, crypto-assets {codes.kinds.crypto}; column 1 = {codes.possession} (ownership).
        Values in foreign currencies are at the monthly average rate of their month. The country goes in as the Agenzia's code from the list in Fascicolo 1 (not needed for crypto).
        {!duties.codesChecked && ' Codes changed in Settings are used.'}
      </p>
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
      {duties.lines.some((l) => l.source === 'bot') && <p className="taxes__hint">The bot's values are in euro at the monthly average rate of their month (from the ECB daily rates); the 31 December prices are the closes of the platforms' daily candles.</p>}
    </section>
  )
}
