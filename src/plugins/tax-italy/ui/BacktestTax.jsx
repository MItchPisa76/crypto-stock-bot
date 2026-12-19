/**
 * Panel 'backtest-result' (under the Backtest tab's comparison): each strategy's result after Italian tax,
 * worked out here in the browser with the plugin's own rules (backtestTax.js) on the comparison's sales lists.
 * The asset's tax category and the plugin's settings come from GET /api/taxes and GET /api/settings.
 */
import { useEffect, useMemo, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { comparisonAfterTax } from '../backtestTax.js'
import { categoryOf } from '../rules.js'
import { defaults } from '../settings.js'
import { eur } from './dutyText.js'
import { pctText, firstNote, yearsText } from './backtestText.js'

/** The plugin's settings and the watched assets (for the tax category), read once. */
function useTaxInputs() {
  const [inputs, setInputs] = useState(null)
  useEffect(() => {
    let alive = true
    Promise.all([api.get('/api/settings'), api.get('/api/taxes')])
      .then(([s, t]) => { if (alive) setInputs({ settings: { ...defaults(), ...(s.taxItaly || {}) }, assets: t.assets || [], categories: t.rules?.categories || {} }) })
      .catch(() => { if (alive) setInputs({ settings: defaults(), assets: [], categories: {} }) })
    return () => { alive = false }
  }, [])
  return inputs
}

function Row({ r, bench }) {
  return (
    <tr className={bench ? 'taxes__bench' : undefined}>
      <th>{r.label}{bench && <><span className="chip" style={{ marginLeft: 8 }}>To beat</span><div className="taxes__hint">one sale at the end</div></>}</th>
      <td>{r.trades}</td>
      <td>{eur(r.profit)}</td>
      <td>{eur(-r.tax)}{r.noRate.length > 0 && <div className="taxes__hint">no rate for {r.noRate.join(', ')}: not counted</div>}</td>
      <td><b>{eur(r.afterTax)}</b></td>
      <td>{pctText(r.returnPct)}</td>
      <td><b>{pctText(r.afterTaxPct)}</b></td>
      <td className="taxes__hint">{yearsText(r.years, eur)}{r.lossLeft > 0 ? `; loss left at the end ${eur(r.lossLeft)}` : ''}</td>
    </tr>
  )
}

export default function BacktestTax({ latest }) {
  const inputs = useTaxInputs()
  // worked out once per comparison: a long test takes a moment, and the page redraws at every status update
  const { category, taxed } = useMemo(() => {
    if (!latest || !inputs) return {}
    const asset = inputs.assets.find((a) => a.id === latest.asset) || { id: latest.asset, type: 'unknown' } // not watched any more: taxed as a stock
    const cat = categoryOf(asset, inputs.settings.categories)
    return { category: cat, taxed: comparisonAfterTax(latest, cat, inputs.settings) }
  }, [latest, inputs])
  if (!latest || !inputs) return null
  return (
    <section className="group taxes taxes__backtest">
      <h3 className="group__title">After Italian tax</h3>
      {!taxed
        ? <p className="taxes__hint">This comparison has no list of sales (it was made before they were kept): run it again to see it after tax.</p>
        : (
          <>
            <table className="taxes__table">
              <thead><tr><th>Strategy</th><th>Trades</th><th>Profit</th><th>Tax</th><th>After tax</th><th>Return</th><th>Return after tax</th><th>Per year</th></tr></thead>
              <tbody>
                {taxed.rows.map((r) => <Row key={r.name} r={r} />)}
                {taxed.benchmark && <Row r={taxed.benchmark} bench />}
              </tbody>
            </table>
            {firstNote(taxed, eur) && <p><b>{firstNote(taxed, eur)}</b></p>}
            <p className="taxes__hint">
              Taxed as {inputs.categories[category]?.label || category} (set ETFs and ETCs in the Taxes plugin's Settings), each sale in its Italian tax year at that year's rate,
              losses carried forward 4 years within the test. The test's money is taken as euro, the tax is taken off at the end (the trades are not changed), and the
              year-end duties (IVAFE, crypto tax) are left out. Sorted by profit after tax.
            </p>
          </>
        )}
    </section>
  )
}
