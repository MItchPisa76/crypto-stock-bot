/**
 * Dashboard parts of the bias-study plugin, found by client/src/pluginUi.js: the Bias view in the chart switch
 * (BiasChart.jsx) and its choices in the row above it (the Legend): the slot kind and the number of sub-periods,
 * kept in this browser (shape.js PREFS_KEY) and shared by both at once (useSharedLocal).
 */
import { useSharedLocal } from '../../../../client/src/hooks.js'
import BiasChart from './BiasChart.jsx'
import { COLORS } from './colors.js'
import { KIND_CHOICES, PART_CHOICES, PREFS_KEY, normalizeChoice } from './shape.js'
import './bias.css'

function useChoice() {
  const [raw, setRaw] = useSharedLocal(PREFS_KEY, '{}')
  const choice = normalizeChoice(raw)
  return [choice, (change) => setRaw(JSON.stringify({ ...choice, ...change }))]
}

function Bias({ symbol }) {
  const [choice] = useChoice()
  return <BiasChart symbol={symbol} choice={choice} />
}

/** The slot kind and the sub-periods, in the row above the chart. */
function Choices() {
  const [choice, set] = useChoice()
  return (
    <div className="bias__choices">
      <div className="bias__kinds" role="radiogroup" aria-label="Slots">
        {KIND_CHOICES.map((k) => (
          <button key={k.id} type="button" role="radio" className="bias__kind" aria-checked={choice.kind === k.id} title={k.title} onClick={() => set({ kind: k.id })}>{k.label}</button>
        ))}
      </div>
      <label className="bias__parts">Sub-periods{' '}
        <select value={choice.parts} onChange={(e) => set({ parts: Number(e.target.value) })}>
          {PART_CHOICES.map((p) => <option key={p} value={p}>{p === 2 ? '2 (halves)' : p}</option>)}
        </select>
      </label>
    </div>
  )
}

export default { colors: COLORS, charts: { bias: { Component: Bias, Legend: Choices } } }
