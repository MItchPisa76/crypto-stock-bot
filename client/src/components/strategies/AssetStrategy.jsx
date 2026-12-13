import { useCallback, useEffect, useState } from 'react'
import { api } from '../../api.js'
import StrategyOptions from './StrategyOptions.jsx'

/**
 * Under the chart: the shown asset's strategy and its own option values. The defaults for every asset
 * stay on the Strategies tab. Reloads when the asset changes or its strategy is changed elsewhere
 * (`current` = the strategy name in the status, e.g. after "Use it" in the Backtest tab).
 */
export default function AssetStrategy({ assetId, pair, current, busy, onToast, onStrategies, onBacktest }) {
  const [data, setData] = useState(null)
  const [saving, setSaving] = useState(false)
  const load = useCallback(() => api.get('/api/strategies').then(setData).catch((e) => onToast?.({ text: e.message, error: true })), [onToast])
  useEffect(() => { load() }, [load, assetId, current])

  const mine = data?.assets.find((a) => a.id === assetId)
  if (!data || !mine || !data.strategies.length) return null // no strategy on: the Strategies tab says what to do

  const run = async (text, fn) => {
    setSaving(true)
    try {
      await fn()
      onToast?.({ text })
      await load()
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    } finally {
      setSaving(false)
    }
  }
  const off = busy || saving
  const used = data.strategies.find((s) => s.name === mine.strategy)

  // the choice of strategy folds away; its options sit in their own panel under it, always shown
  return (
    <>
    <details className="group strats__asset strats__under" open>
      <summary className="group__title">{pair} strategy{used && <>: {used.label}</>}</summary>
      {mine.wanted !== mine.strategy && (
        <p className="cfg__warning" role="note">
          {pair} is set to {mine.wanted}, which is not switched on: it uses {used?.label.toLowerCase()} for now. Switch its plugin on in the Plugins tab to bring it back.
        </p>
      )}
      <div className="choice" role="radiogroup" aria-label={`${pair} strategy`}>
        {data.strategies.map((s) => (
          <label key={s.name}>
            <input type="radio" name="asset-strategy" disabled={off} checked={mine.strategy === s.name}
              onChange={() => run(`${pair} now uses ${s.label.toLowerCase()}`, () => api.post('/api/assets/strategy', { id: assetId, name: s.name }))} />
            <span className="choice__name">{s.label}</span>
            <span className="choice__desc">{s.description}</span>
          </label>
        ))}
      </div>
      <p className="group__hint">An open position stays and is closed by the new strategy's rules or its stops.</p>
    </details>
      {used && (
        <section className="group strats__asset strats__under" aria-label={`${used.label} options for ${pair}`}>
          <h4 className="strats__sub">{used.label} options for {pair}</h4>
          <p className="group__hint">
            Only for {pair}. Empty means the default for every asset, set on the{' '}
            <button type="button" className="linkbtn" onClick={onStrategies}>Strategies tab</button>.
            After a change {pair} re-reads its price history with the new values.
          </p>
          <StrategyOptions
            options={used.options}
            base={used.defaults}
            own={mine.own}
            busy={off}
            saveLabel={`Save for ${pair}`}
            onSave={(values) => run(Object.keys(values).length ? `${pair} uses its own ${used.label.toLowerCase()} options` : `${pair} is back to the default options`,
              () => api.post('/api/strategies/options', { strategy: used.name, id: assetId, values }))}
          />
          <div><button type="button" className="btn btn--small" onClick={onBacktest}>Backtest it</button> <span className="group__hint">Compare strategies on {pair}'s past prices, with these options.</span></div>
        </section>
      )}
    </>
  )
}
