import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import StrategyOptions from './strategies/StrategyOptions.jsx'

/**
 * The Strategies tab: the selected asset's strategy and its own option values, then every strategy with
 * its description, its default options and the assets using it. The strategies are plugins (Plugins tab,
 * Strategies section); the data comes from GET /api/strategies.
 */
export default function StrategiesPanel({ assetId, pair, busy, onToast, onPlugins, onBacktest }) {
  const [data, setData] = useState(null)
  const [saving, setSaving] = useState(false)
  const load = useCallback(() => api.get('/api/strategies').then(setData).catch((e) => onToast?.({ text: e.message, error: true })), [onToast])
  useEffect(() => { load() }, [load])
  if (!data) return <p className="group__hint">Loading the strategies…</p>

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
  const byName = Object.fromEntries(data.strategies.map((s) => [s.name, s]))
  const mine = data.assets.find((a) => a.id === assetId)
  const current = mine && byName[mine.strategy]

  if (!data.strategies.length) {
    return (
      <div className="group">
        <p className="cfg__warning" role="status">
          No strategy is switched on, so the bot only watches prices: it makes no buys and no signal sales (stops and take-profits still work).
        </p>
        <p className="group__hint">Switch a strategy on in the Plugins tab, Strategies section, then restart the bot.</p>
        <div><button type="button" className="btn btn--small" onClick={onPlugins}>Open the Plugins tab</button></div>
      </div>
    )
  }

  return (
    <div className="strats">
      <p className="group__hint" style={{ margin: 0 }}>
        A strategy decides when to buy and sell. Pick one per asset and change its options: for one asset, or as the default for every asset using it.
        Each strategy is a plugin you can switch off on the <button type="button" className="linkbtn" onClick={onPlugins}>Plugins tab</button>.
      </p>

      {mine && (
        <section className="group strats__asset">
          <h3 className="group__title">{pair}</h3>
          {mine.wanted !== mine.strategy && (
            <p className="cfg__warning" role="note">
              {pair} is set to {mine.wanted}, which is not switched on: it uses {current?.label.toLowerCase()} for now. Switch its plugin on in the Plugins tab to bring it back.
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
          {current && (
            <>
              <h4 className="strats__sub">{current.label} options for {pair}</h4>
              <p className="group__hint">Only for {pair}. Empty means the strategy's default (below). After a change {pair} re-reads its price history with the new values.</p>
              <StrategyOptions
                options={current.options}
                base={current.defaults}
                own={mine.own}
                busy={off}
                saveLabel={`Save for ${pair}`}
                onSave={(values) => run(Object.keys(values).length ? `${pair} uses its own ${current.label.toLowerCase()} options` : `${pair} is back to the default options`,
                  () => api.post('/api/strategies/options', { strategy: current.name, id: assetId, values }))}
              />
              <div><button type="button" className="btn btn--small" onClick={onBacktest}>Backtest it</button> <span className="group__hint">Compare strategies on {pair}'s past prices, with these options.</span></div>
            </>
          )}
        </section>
      )}

      {data.strategies.map((s) => (
        <section key={s.name} className="group strats__card">
          <h3 className="group__title">{s.label} <span className="chip">{s.name}</span></h3>
          <p className="group__hint" style={{ margin: 0 }}>{s.description}</p>
          <p className="group__hint" style={{ margin: 0 }}>
            {s.assets.length ? <>Used by {s.assets.map((id) => <span key={id} className="chip">{id}</span>)}</> : 'No asset uses it.'}
            {s.plugin && <> From the {s.plugin} plugin.</>}
          </p>
          <details>
            <summary>Default options</summary>
            <p className="group__hint">For every asset using {s.label.toLowerCase()} that has no value of its own. Without a value here: .env / bot.config.json, then the strategy's own default.</p>
            <StrategyOptions
              options={s.options}
              base={{ ...s.codeDefaults, ...s.configDefaults }}
              own={s.savedDefaults}
              busy={off}
              saveLabel="Save defaults"
              resetLabel="Back to the built-in defaults"
              onSave={(values) => run(`New default options for ${s.label.toLowerCase()}`, () => api.post('/api/strategies/options', { strategy: s.name, values }))}
            />
          </details>
        </section>
      ))}
    </div>
  )
}
