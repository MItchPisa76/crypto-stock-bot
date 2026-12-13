/**
 * The Signals tab: every signal, what triggers it, its options with the plugin's default value and the value each
 * strategy uses now, and what each reaction does. Read only: the values are changed in the plugin's Settings dialog
 * (Plugins tab), on the Strategies tab, under the chart (one asset) or in a position's dialog (one position).
 */
import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { DEFAULTS, OPTIONS, REACTIONS, SIGNAL_LIST } from '../options.js'
import './signals.css'

const byKey = Object.fromEntries(OPTIONS.map((o) => [o.key, o]))
const UNITS = { tightenPct: '%', trendPct: '%', dropPct: '%', stallPct: '%', trendMinutes: ' min', dropMinutes: ' min', stallHours: ' h' }

/** A value as the dashboard shows it: a choice by its label, a number with its unit. */
function shown(key, value) {
  if (value === undefined || value === null || value === '') return '–'
  const o = byKey[key]
  if (o?.type === 'choice') return o.choices.find((c) => c.value === value)?.label ?? String(value)
  return `${value}${UNITS[key] || ''}`
}

export default function SignalsTab({ onToast }) {
  const [strategies, setStrategies] = useState([])
  useEffect(() => {
    api.get('/api/strategies').then((d) => setStrategies(d.strategies || [])).catch((e) => onToast?.({ text: e.message, error: true }))
  }, [onToast])
  // what each strategy uses now for all its assets: code defaults < bot.config.json < saved on the dashboard
  const now = strategies.map((s) => ({ name: s.name, label: s.label, values: { ...s.codeDefaults, ...s.configDefaults, ...s.savedDefaults } }))

  return (
    <div className="signals__tab">
      <section className="group">
        <h3 className="group__title">Position signals</h3>
        <p className="group__hint">
          A signal is something that happens while a position is open. For each one you choose a reaction. The bot asks at every candle
          close and when the strategy gives a signal, in paper trading, with real money and in backtests.
        </p>
        <ul className="signals__list">
          <li><b>Who decides:</b> a position's own choice (its Open a position form or its dialog) wins over the asset's (under the chart), which wins over the strategy's (Strategies tab or this plugin's Settings), which wins over the defaults below.</li>
          <li><b>Order:</b> the sell or buy signal first; then, at each candle close, sharp drop, trend turns down, overbought and no progress, and the first one that acts is used.</li>
          <li><b>Safety:</b> a reaction can only sell, keep the position or move its stop closer to the price. The stop-loss, take-profit, trailing stop and the real-money limits always stay.</li>
          <li><b>Shorts:</b> every watch is mirrored (a rise instead of a fall, RSI below 100 minus the level).</li>
          <li><b>Plugin off:</b> a sell signal simply sells and nothing else is watched.</li>
        </ul>
      </section>

      <section className="group">
        <h3 className="group__title">Reactions</h3>
        <table className="signals__table">
          <tbody>
            {REACTIONS.map((r) => <tr key={r.value}><th scope="row">{r.label}</th><td>{r.text}</td></tr>)}
          </tbody>
        </table>
      </section>

      {SIGNAL_LIST.map((sig) => (
        <section key={sig.id} className="group">
          <h3 className="group__title">{sig.label}{byKey[sig.keys[0]] && DEFAULTS[sig.keys[0]] === 'off' ? <span className="chip signals__off">off by default</span> : null}</h3>
          <p className="group__hint">{sig.description}</p>
          <table className="signals__table">
            <thead>
              <tr>
                <th>Option</th><th>What it means</th><th>Default</th>
                {now.map((s) => <th key={s.name}>{s.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {sig.keys.map((k) => (
                <tr key={k}>
                  <th scope="row">{byKey[k]?.label ?? k}</th>
                  <td className="signals__hint">{byKey[k]?.hint}</td>
                  <td>{shown(k, DEFAULTS[k])}</td>
                  {now.map((s) => {
                    const v = s.values[k]
                    return <td key={s.name} className={v !== undefined && v !== DEFAULTS[k] ? 'signals__changed' : ''}>{shown(k, v ?? DEFAULTS[k])}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <p className="group__hint">
        A value in bold differs from the default. To change them: this plugin's <b>Settings</b> on the Plugins tab or the Strategies tab (one strategy, all
        its assets), the strategy panel under the chart (one asset), a position's dialog (one position).
      </p>
    </div>
  )
}
