import { api } from '../../api.js'
import StrategyOptions from './StrategyOptions.jsx'
import { applyEach, applyText, mergedOwn, selectionStrategy, sharedValues } from '../../assetSelection.js'

/**
 * On top of the Strategies tab while assets are selected in the asset list (Select): one strategy and one set of
 * options and signals for all of them. `data` = GET /api/strategies, `ids` = the selected assets,
 * `run(fn)` = the tab's save wrapper (busy, reload), `fn` returns the toast `{ text, error }`.
 * The options form shows only once they all use the same strategy; a save changes only the options changed in the
 * form, so each asset keeps its other values of its own (assetSelection.js mergedOwn).
 */
export default function SelectedStrategy({ data, ids, busy, run, onDone }) {
  const { strategy, uses } = selectionStrategy(data.assets, ids)
  const labelOf = (name) => data.strategies.find((s) => s.name === name)?.label || name
  const used = data.strategies.find((s) => s.name === strategy)
  const n = ids.length
  const count = `${n} selected ${n === 1 ? 'asset' : 'assets'}`

  const setStrategy = (s) => run(async () => {
    const result = await applyEach(ids, (id) => api.post('/api/assets/strategy', { id, name: s.name }))
    return { text: applyText(result, s.label), error: result.failed.length > 0 }
  })

  const mine = data.assets.filter((a) => ids.includes(a.id))
  const shared = sharedValues(mine.map((a) => a.own))
  const saveOptions = (changed) => run(async () => {
    const start = { ...used.defaults, ...shared }
    const end = { ...used.defaults, ...changed }
    const result = await applyEach(ids, (id) => {
      const own = mine.find((a) => a.id === id)?.own || {}
      return api.post('/api/strategies/options', { strategy: used.name, id, values: mergedOwn(own, start, end, used.defaults) })
    })
    return { text: applyText(result, used.label, `saved with the new ${used.label.toLowerCase()} options`), error: result.failed.length > 0 }
  })
  const resetOptions = () => run(async () => {
    const result = await applyEach(ids, (id) => api.post('/api/strategies/options', { strategy: used.name, id, values: {} }))
    return { text: applyText(result, used.label, 'back to the default options'), error: result.failed.length > 0 }
  })

  return (
    <section className="group strats__card strats__selected" aria-label={`Strategy for the ${count}`}>
      <h3 className="group__title">Strategy for the {count}</h3>
      <p className="group__hint" style={{ margin: 0 }}>
        {ids.map((id) => <span key={id} className="chip">{id}</span>)}
        {' '}<button type="button" className="linkbtn" onClick={onDone}>Stop selecting</button>
      </p>
      {!strategy && (
        <p className="group__hint" role="note">
          They use different strategies now: {uses.map((u) => `${labelOf(u.name).toLowerCase()} (${u.ids.length})`).join(', ')}.
          Pick one for all of them to set its options and signals here.
        </p>
      )}
      <div className="choice" role="radiogroup" aria-label={`Strategy for the ${count}`}>
        {data.strategies.map((s) => (
          <label key={s.name}>
            <input type="radio" name="selected-strategy" disabled={busy} checked={strategy === s.name} onChange={() => setStrategy(s)} />
            <span className="choice__name">{s.label}</span>
            <span className="choice__desc">{s.description}</span>
          </label>
        ))}
      </div>
      <p className="group__hint">An open position stays and is closed by the new strategy's rules or its stops.</p>
      {used && (
        <>
          <h4 className="strats__sub">{used.label} options and signals for the {count}</h4>
          <p className="group__hint">
            The form shows a value of their own only where they all have the same one. Saving changes only the options you change here;
            each asset keeps its other values. After a change each asset re-reads its price history with the new values.
          </p>
          <StrategyOptions
            options={used.options}
            base={used.defaults}
            own={shared}
            busy={busy}
            saveLabel={`Save for ${n} ${n === 1 ? 'asset' : 'assets'}`}
            resetLabel="All back to the default options"
            canReset={mine.some((a) => Object.keys(a.own).length > 0)}
            onReset={resetOptions}
            onSave={saveOptions}
          />
        </>
      )}
    </section>
  )
}
