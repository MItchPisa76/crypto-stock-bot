/**
 * "After tax" on the Taxes tab: the year's profit, the income tax and the year-end duties taken off, and in the
 * running year the open positions as if sold now (an estimate). Figures from GET /api/taxes afterTax.
 */
import { splitId } from '../../../../client/src/format.js'
import { eur } from './dutyText.js'
import { taxPctText } from './afterTaxText.js'

function OpenEstimate({ open, money }) {
  if (!open || (!open.positions.length && !open.notCounted.length)) return null
  return (
    <div className="taxes__aftertax-open">
      <h4>Open positions, if sold now (estimate)</h4>
      <table className="taxes__table">
        <tbody>
          <tr><th>Gain if sold now</th><td>{eur(open.gain)}</td></tr>
          <tr><th>Extra tax</th><td>{eur(-open.extraTax)}</td></tr>
          <tr><th>After tax</th><td><b>{eur(open.afterTax)}</b></td></tr>
        </tbody>
      </table>
      <p className="taxes__hint">
        {money === 'paper'
          ? 'At the last price, with the sell fee at the position\'s fee rate (no slippage).'
          : 'At the last price and the latest ECB rate, with the sell fee at the buy fee\'s rate.'} The extra tax takes this year's
        losses and the losses carried in into account. {open.positions.length} {open.positions.length === 1 ? 'position' : 'positions'} counted.
      </p>
      {open.notCounted.map((n) => <p key={n.id} className="taxes__hint">{splitId(n.id).symbol}: not counted, {n.why}.</p>)}
    </div>
  )
}

export default function AfterTaxPanel({ afterTax, money }) {
  if (!afterTax) return null
  const y = afterTax.year
  const pct = taxPctText(y.taxPct)
  return (
    <section className="taxes__aftertax">
      <h3>After tax</h3>
      <table className="taxes__table">
        <tbody>
          <tr><th>Profit before tax</th><td>{eur(y.profit)}</td><td className="taxes__hint">{y.counted} {y.counted === 1 ? 'sale' : 'sales'} counted, fees included{y.notCounted ? `; ${y.notCounted} not counted` : ''}</td></tr>
          <tr><th>Income tax</th><td>{eur(-y.incomeTax)}</td><td className="taxes__hint">the baskets above</td></tr>
          {money === 'real' && <tr><th>Year-end duties</th><td>{eur(-y.duties)}</td><td className="taxes__hint">IVAFE and crypto tax to pay, below</td></tr>}
          <tr><th>Profit after tax</th><td><b>{eur(y.afterTax)}</b></td><td className="taxes__hint">{pct ? `taxes: ${pct}` : ''}</td></tr>
        </tbody>
      </table>
      <OpenEstimate open={afterTax.open} money={money} />
    </section>
  )
}
