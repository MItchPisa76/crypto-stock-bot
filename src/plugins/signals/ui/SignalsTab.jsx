/**
 * The Signals tab: one card per signal for the chosen strategy (it starts on the shown asset's strategy): on or off
 * and what its reaction does, its options (changed ones in bold, with the default), what it did in the closed trades
 * of that strategy's assets (or of every asset) and the open positions it acts on now. "How signals work" folds
 * open with the rules and every reaction. Read only: "Change the values" opens the Strategies tab; the plugin's
 * Settings (Plugins tab), the panel under the chart (one asset) and a position's dialog change them too.
 * Pure helpers in tabCards.js.
 */
import { useEffect, useMemo, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { dateTime, signedMoney, splitId, tone } from '../../../../client/src/format.js'
import { REACTIONS } from '../options.js'
import { statsText } from './foldStats.js'
import { assetsOf, signalCards, summaryOf } from './tabCards.js'
import './signals.css'

/** "+12.50 $ · −3.00 €", or null when there is nothing. */
function Net({ net }) {
  const parts = Object.entries(net)
  if (!parts.length) return null
  return parts.map(([sign, v], i) => (
    <span key={sign}>{i > 0 && ' · '}<span className={tone(v)}>{signedMoney(v)} {sign}</span></span>
  ))
}

function Card({ card, scopeText }) {
  return (
    <article className={`sigcard${card.on ? '' : ' sigcard--off'}`} aria-labelledby={`sigcard-${card.id}`}>
      <header className="sigcard__head">
        <h4 className="sigcard__title" id={`sigcard-${card.id}`}>{card.label}</h4>
        <span className={`chip${card.on ? ' chip--gain' : ''}`}>{card.on ? 'On' : 'Off'}</span>
      </header>
      <p className="sigcard__desc">{card.description}</p>
      <p className="sigcard__does">
        <b>{card.reaction}</b>
        {card.options[0].changed && <span className="sigcard__default"> (default {card.options[0].default})</span>}
        {card.on && card.reactionText ? <> – {card.reactionText}</> : null}
      </p>
      {card.extra > 0 && (
        <dl className="sigcard__opts">
          {card.options.slice(1).map((o) => (
            <div key={o.key} className="sigcard__opt" title={o.hint}>
              <dt>{o.label}</dt>
              <dd className={o.changed ? 'signals__changed' : ''}>{o.value}{o.changed && <span className="sigcard__default"> (default {o.default})</span>}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="sigcard__record">
        <span className="sigcard__label">{scopeText}</span>
        <span>{statsText(card.stats)}</span>
        {card.stats.trades > 0 && <span>Net <Net net={card.net} /></span>}
        {card.stats.last && <span>Last {dateTime(card.stats.last)}</span>}
      </div>
      {card.now.length > 0 && (
        <ul className="sigcard__now">
          {card.now.map((n) => <li key={n.symbol}><b>{n.name}</b>: {n.text.toLowerCase()}</li>)}
        </ul>
      )}
    </article>
  )
}

export default function SignalsTab({ status, selected, trades = [], onOpenTab, onToast }) {
  const [strategies, setStrategies] = useState([])
  const [name, setName] = useState('')
  const [allAssets, setAllAssets] = useState(false)
  const symbols = status?.symbols || []
  useEffect(() => {
    api.get('/api/strategies').then((d) => setStrategies(d.strategies || [])).catch((e) => onToast?.({ text: e.message, error: true }))
  }, [onToast])
  // start on the shown asset's strategy, else the first one
  const shownStrategy = symbols.find((s) => s.symbol === selected)?.strategy?.name
  const chosen = strategies.find((s) => s.name === name) || strategies.find((s) => s.name === shownStrategy) || strategies[0]

  const cards = useMemo(() => {
    if (!chosen) return []
    // what the strategy uses now for its assets: code defaults < bot.config.json < saved on the dashboard
    const values = { ...chosen.codeDefaults, ...chosen.configDefaults, ...chosen.savedDefaults }
    const names = Object.fromEntries(symbols.map((s) => [s.symbol, splitId(s.symbol).symbol]))
    return signalCards({ values, trades, ids: allAssets ? null : assetsOf(symbols, chosen.name), positions: status?.positions || [], names })
  }, [chosen, trades, allAssets, symbols, status?.positions])
  const sum = summaryOf(cards)
  const count = chosen ? symbols.filter((s) => s.strategy?.name === chosen.name).length : 0
  const scopeText = allAssets ? 'All assets' : `Assets on ${chosen?.label.toLowerCase() || 'this strategy'}`

  return (
    <div className="signals__tab">
      <div className="sigtab__bar">
        <label className="sigtab__pick">
          Strategy
          <select value={chosen?.name || ''} onChange={(e) => setName(e.target.value)} disabled={!strategies.length}>
            {strategies.map((s) => <option key={s.name} value={s.name}>{s.label}</option>)}
          </select>
        </label>
        <div className="sigtab__scope" role="group" aria-label="Trades counted">
          <button type="button" className={`btn btn--small${allAssets ? '' : ' btn--solid'}`} aria-pressed={!allAssets} onClick={() => setAllAssets(false)}>
            Its assets ({count})
          </button>
          <button type="button" className={`btn btn--small${allAssets ? ' btn--solid' : ''}`} aria-pressed={allAssets} onClick={() => setAllAssets(true)}>
            All assets ({symbols.length})
          </button>
        </div>
        {onOpenTab && <button type="button" className="btn btn--small" onClick={() => onOpenTab('strategies')}>Change the values</button>}
      </div>

      {chosen ? (
        <p className="sigtab__summary">
          <b>{sum.on} of {sum.total}</b> signals on for {chosen.label.toLowerCase()} ·{' '}
          {sum.acted ? <>they acted in <b>{sum.acted}</b> closed {sum.acted === 1 ? 'trade' : 'trades'}, net <Net net={sum.net} /></> : 'no closed trade yet'}
          {sum.now > 0 && <> · acting on <b>{sum.now}</b> open {sum.now === 1 ? 'position' : 'positions'} now</>}
        </p>
      ) : (
        <p className="group__hint">Switch on a strategy plugin first: the signals are options of each strategy.</p>
      )}

      <div className="sigtab__cards">
        {cards.map((c) => <Card key={c.id} card={c} scopeText={scopeText} />)}
      </div>

      <details className="group sigtab__how">
        <summary className="group__title">How signals work</summary>
        <p className="group__hint">
          A signal is something that happens while a position is open. For each one you choose a reaction. The bot asks at every candle
          close and when the strategy gives a signal, in paper trading, with real money and in backtests.
        </p>
        <ul className="signals__list">
          <li><b>Who decides:</b> a position's own choice (its Open a position form or its dialog) wins over the asset's (under the chart), which wins over the strategy's (Strategies tab or this plugin's Settings), which wins over the defaults.</li>
          <li><b>Order:</b> the sell or buy signal first; then, at each candle close, sharp drop, trend turns down, overbought, no progress and profit covers the fees, and the first one that acts is used.</li>
          <li><b>Safety:</b> a reaction can only sell, keep the position or move its stop closer to the price. The stop-loss, take-profit, trailing stop and the real-money limits always stay.</li>
          <li><b>Shorts:</b> every watch is mirrored (a rise instead of a fall, RSI below 100 minus the level).</li>
          <li><b>Counted trades:</b> a closed trade counts for a signal when that signal sold it or moved the stop it ended at; a plain sale by the strategy's sell signal counts for Sell signal.</li>
          <li><b>Plugin off:</b> a sell signal simply sells and nothing else is watched.</li>
        </ul>
        <table className="signals__table">
          <caption className="sigtab__caption">Reactions</caption>
          <tbody>
            {REACTIONS.map((r) => <tr key={r.value}><th scope="row">{r.label}</th><td>{r.text}</td></tr>)}
          </tbody>
        </table>
      </details>
    </div>
  )
}
