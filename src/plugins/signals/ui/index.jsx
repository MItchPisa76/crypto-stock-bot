/**
 * Dashboard parts of the signals plugin, found by client/src/pluginUi.js: its Settings dialog on the Plugins tab and
 * its Signals tab (SignalsTab.jsx: every signal, its defaults and an explanation) and the fold-down under each
 * asset's strategy in the assets list (StrategyFold.jsx, place 'strategy-fold').
 * Each signal with its description and its options, for one strategy at a time. The values are the strategy's
 * default options (the same ones as on the Strategies tab; per asset under the chart), so backtests use them too.
 * A position's own reactions are set in the Open a position form and its dialog (core SignalReactions.jsx).
 */
import { useCallback, useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import StrategyOptions from '../../../../client/src/components/strategies/StrategyOptions.jsx'
import { SIGNAL_LIST } from '../options.js'
import SignalsTab from './SignalsTab.jsx'
import StrategyFold from './StrategyFold.jsx'

function Settings({ busy, onToast }) {
  const [data, setData] = useState(null)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const load = useCallback(() => api.get('/api/strategies').then((d) => {
    setData(d)
    setName((n) => n || d.strategies[0]?.name || '')
  }).catch((e) => onToast?.({ text: e.message, error: true })), [onToast])
  useEffect(() => { load() }, [load])

  const s = data?.strategies.find((x) => x.name === name)
  if (!data) return null
  if (!s) return <p className="group__hint">Switch on a strategy plugin first: the signals are options of each strategy.</p>

  const base = { ...s.codeDefaults, ...s.configDefaults }
  // save one signal's options, keeping the strategy's other saved options (the server replaces the whole set)
  const saveSignal = async (keys, values, label) => {
    const others = Object.fromEntries(Object.entries(s.savedDefaults).filter(([k]) => !keys.includes(k)))
    setSaving(true)
    try {
      await api.post('/api/strategies/options', { strategy: s.name, values: { ...others, ...values } })
      onToast?.({ text: `${label}: saved for ${s.label.toLowerCase()}` })
      await load()
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <h3 className="group__title">Position signals</h3>
      <p className="group__hint">
        What an open position does when something happens. Each signal is an option of every strategy: set here or on the Strategies tab
        for all assets, under the chart for one asset, and for one position in its form or its dialog. Backtests use them too.
        The new signals start off. A reaction can only sell, keep the position or tighten its stop: the stop-loss, take-profit and trailing stop always stay.
      </p>
      <label className="field" style={{ display: 'grid', gap: 4, maxWidth: 320, margin: '8px 0 4px' }}>
        <span>Strategy</span>
        <select value={name} onChange={(e) => setName(e.target.value)}>
          {data.strategies.map((x) => <option key={x.name} value={x.name}>{x.label}</option>)}
        </select>
      </label>
      {SIGNAL_LIST.map((sig) => {
        const options = s.options.filter((o) => sig.keys.includes(o.key))
        if (!options.length) return null
        const pick = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => sig.keys.includes(k)))
        return (
          <section key={sig.id} className="group signals__item">
            <h4 className="strats__sub">{sig.label}</h4>
            <p className="group__hint">{sig.description}</p>
            <StrategyOptions
              options={options}
              grouped={false}
              base={pick(base)}
              own={pick(s.savedDefaults)}
              busy={busy || saving}
              saveLabel="Save"
              onSave={(values) => saveSignal(sig.keys, values, sig.label)}
            />
          </section>
        )
      })}
    </>
  )
}

/** "Now:" line on the Plugins tab: positions with reactions of their own. */
const recap = ({ status }) => {
  const own = (status?.positions || []).filter((p) => p.signalExit || (p.signals && Object.keys(p.signals).length)).length
  return own ? `${own} ${own === 1 ? 'position has' : 'positions have'} reactions of ${own === 1 ? 'its' : 'their'} own` : 'Every position follows its strategy'
}

export default { settings: Settings, recap, tabs: { signals: SignalsTab }, panels: { 'strategy-fold': StrategyFold } }
