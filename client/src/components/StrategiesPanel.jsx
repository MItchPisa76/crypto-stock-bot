import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import StrategyOptions from './strategies/StrategyOptions.jsx'
import SelectedStrategy from './strategies/SelectedStrategy.jsx'

/**
 * The Strategies tab: every strategy with its description, its default options and the assets using it.
 * The shown asset's own strategy and options are under the chart (strategies/AssetStrategy.jsx). The strategies are plugins (Plugins tab,
 * Strategies section); the data comes from GET /api/strategies.
 * `selectedIds` = assets selected in the asset list (Select): one strategy, options and signals for all of them on top
 * (strategies/SelectedStrategy.jsx); `onStopSelecting` ends the selection.
 */
export default function StrategiesPanel({ busy, onToast, onPlugins, selectedIds = [], onStopSelecting }) {
  const [data, setData] = useState(null)
  const [saving, setSaving] = useState(false)
  const load = useCallback(() => api.get('/api/strategies').then(setData).catch((e) => onToast?.({ text: e.message, error: true })), [onToast])
  const picked = selectedIds.join(' ')
  useEffect(() => { load() }, [load, picked]) // again when the selection changes: its strategy may have changed in the asset list
  if (!data) return <p className="group__hint">Loading the strategies…</p>

  // `fn` gives the toast itself ({ text, error }) when `text` is null
  const run = async (text, fn) => {
    setSaving(true)
    try {
      const toast = await fn()
      onToast?.(text === null ? toast : { text })
      await load()
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    } finally {
      setSaving(false)
    }
  }
  const off = busy || saving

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
        A strategy decides when to buy and sell. Here are the default options for every asset using it; pick an asset's strategy and its own options under the chart.
        Each strategy is a plugin you can switch off on the <button type="button" className="linkbtn" onClick={onPlugins}>Plugins tab</button>.
      </p>

      {selectedIds.length > 0 && (
        <SelectedStrategy data={data} ids={selectedIds} busy={off} run={(fn) => run(null, fn)} onDone={onStopSelecting} />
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
