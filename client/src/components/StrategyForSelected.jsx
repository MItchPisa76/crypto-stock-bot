import { useEffect, useState } from 'react'
import { api } from '../api.js'

/**
 * Under the asset list while selecting: pick a strategy and give it to every selected asset. `onStrategies` opens the
 * Strategies tab, where the selected assets also get their options and signals together.
 */
export default function StrategyForSelected({ ids, busy, onApply, onStrategies }) {
  const [list, setList] = useState(null)
  const [name, setName] = useState('')
  useEffect(() => {
    api.get('/api/strategies').then((d) => {
      setList(d.strategies)
      setName((n) => n || d.strategies[0]?.name || '')
    }).catch(() => setList([]))
  }, [])

  if (list && !list.length) return <p className="watch__pickbar group__hint">No strategy is switched on (Plugins tab).</p>
  const label = list?.find((s) => s.name === name)?.label || name
  return (
    <div className="watch__pickbar">
      <label className="field">
        <span>Strategy for the selected</span>
        <select value={name} disabled={!list || busy} onChange={(e) => setName(e.target.value)}>
          {(list || []).map((s) => <option key={s.name} value={s.name}>{s.label}</option>)}
        </select>
      </label>
      <button type="button" className="btn btn--small" disabled={!ids.length || !name || busy} onClick={() => onApply(name, label)}>
        {ids.length ? `Use it on ${ids.length} ${ids.length === 1 ? 'asset' : 'assets'}` : 'Select assets first'}
      </button>
      {onStrategies && ids.length > 0 && (
        <button type="button" className="linklike" onClick={onStrategies}>Options and signals for the selected: Strategies tab</button>
      )}
    </div>
  )
}
