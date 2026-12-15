/**
 * The Stage (board view of the view-stage plugin): favorites on the left, a live line of signals on top, and in the
 * center a chart of the open positions only, or of the one asset picked (in the favorites, the signals line or the
 * assets list). The chart choices are the dashboard's chart tools (Line, Candles, Orbit...) for one asset and the
 * Portfolio charts (Orbit) for the open positions; each with its own tool buttons. Animations: Magic.jsx.
 */
import { useEffect, useRef, useState } from 'react'
import { clock, pct, priceIn, splitId } from '../../../../client/src/format.js'
import { usePluginColors } from '../../../../client/src/usePluginColors.js'
import AssetStrategy from '../../../../client/src/components/strategies/AssetStrategy.jsx'
import Magic from './Magic.jsx'
import { ANIMATIONS } from './prefs.js'
import { currentSignals, diffEvents, keepEvents } from './events.js'
import { favoritesOf, focusStatus, hasRatings } from './stage.js'
import { useAnimation, useStageChart } from './usePrefs.js'
import { COLORS } from './colors.js'
import './stage.css'

const SIGNAL_CHIP = { buy: ['gain', 'Buy signal'], sell: ['loss', 'Sell signal'], short: ['loss', 'Short signal'] }

function Favorites({ status, current, onPick }) {
  const list = favoritesOf(status)
  return (
    <aside className="stage__favs" aria-label="Favorites">
      <h3 className="stage__h">Favorites</h3>
      {!hasRatings(status) && <p className="stage__hint">Switch on the Favorites and stars plugin (Plugins tab) to mark favorites.</p>}
      {hasRatings(status) && !list.length && <p className="stage__hint">Mark assets with ♥ in the assets list. A favorite with an open position is in the chart.</p>}
      <ul>
        {list.map((s) => {
          const [tone, word] = SIGNAL_CHIP[s.lastSignal] || []
          return (
            <li key={s.symbol}>
              <button type="button" className="stage__fav" aria-current={current === s.symbol} onClick={() => onPick(s.symbol)} title={s.rating.note || undefined}>
                <span className="stage__favname">{splitId(s.symbol).symbol}</span>
                <span className="stage__favprice">{s.lastPrice ? priceIn(s.lastPrice, s.symbol) : '–'}</span>
                <span className="stage__favstars" aria-label={`${s.rating.stars || 0} of 5 stars`}>{'★'.repeat(s.rating.stars || 0)}<span>{'★'.repeat(5 - (s.rating.stars || 0))}</span></span>
                {word && <span className={`chip chip--${tone}`}>{word}</span>}
                {s.rating.note && <span className="stage__favnote">{s.rating.note}</span>}
              </button>
            </li>
          )
        })}
      </ul>
    </aside>
  )
}

function SignalsLine({ events, onPick }) {
  return (
    <div className="stage__line" role="log" aria-label="Signals" aria-live="polite">
      <span className="stage__linetitle">Signals</span>
      {!events.length && <span className="stage__hint">No signals yet: they show here as they come.</span>}
      {events.map((e) => (
        <button key={e.key} type="button" className={`stage__event tone--${e.tone}`} onClick={() => onPick(e.id)} title="Show this asset">
          <span className="stage__eventtime">{clock(e.at)}</span> {e.text}
        </button>
      ))}
    </div>
  )
}

/** The positions over the chart in 'all' mode: name, change; a click shows that one alone. */
function PositionChips({ status, onPick }) {
  const last = Object.fromEntries((status.symbols || []).map((s) => [s.symbol, s.lastPrice]))
  return (
    <div className="stage__chips">
      {(status.positions || []).map((p) => {
        const now = last[p.symbol]
        const ch = now ? ((now - p.entry) / p.entry) * 100 * (p.leverage || 1) * (p.short ? -1 : 1) : null
        return (
          <button key={p.symbol} type="button" className={`chip chip--${ch >= 0 ? 'gain' : 'loss'}`} onClick={() => onPick(p.symbol)}>
            {splitId(p.symbol).symbol}{p.short ? ' short' : ''} {ch === null ? '' : pct(ch, 1, true)}
          </button>
        )
      })}
    </div>
  )
}

export default function Stage({ status, selected, onSelect, charts = [], portfolioCharts = [], chartProps, onShowPosition, onShowInChart, onOpenPosition, onStrategies, onBacktest, busy, onToast }) {
  const [animation, setAnimation] = useAnimation()
  const [mode, setMode] = useState(() => ((status?.positions || []).length ? 'all' : 'asset'))
  const colors = usePluginColors('view-stage', COLORS)

  // a pick in the assets list (the shown asset changes) shows that asset alone
  const firstPick = useRef(true)
  useEffect(() => { if (firstPick.current) { firstPick.current = false; return } setMode('asset') }, [selected])
  const pick = (id) => { setMode('asset'); onSelect?.(id) }

  // the signals line and the animations: what changed since the last status
  const prev = useRef(null)
  const [events, setEvents] = useState(() => currentSignals(status))
  const [playing, setPlaying] = useState([])
  useEffect(() => {
    const added = diffEvents(prev.current, status)
    prev.current = status
    if (!added.length) return
    setEvents((list) => keepEvents(list, added))
    const shown = added.filter((e) => e.animate)
    if (shown.length && animation !== 'off') setPlaying((list) => [...list, ...shown].slice(-3))
  }, [status]) // eslint-disable-line react-hooks/exhaustive-deps
  const done = (key) => setPlaying((list) => list.filter((e) => e.key !== key))

  // the center: one asset with the chart tools, or the open positions with the Portfolio charts
  const choices = mode === 'asset'
    ? charts.map((c) => ({ id: c.id, label: c.label, draw: () => <c.Component {...chartProps} />, tools: c.Legend ? () => <c.Legend {...chartProps} /> : null }))
    : portfolioCharts.map((c) => ({
      id: c.label, label: c.label, tools: null,
      draw: () => <c.Component status={focusStatus(status)} selected={selected} onSelect={pick} onShowPosition={onShowPosition} onShowInChart={onShowInChart} onOpenPosition={onOpenPosition} />,
    }))
  const [chartId, setChartId] = useStageChart(mode)
  const chart = choices.find((c) => c.id === chartId) || choices[0] || null
  const positions = status?.positions || []
  const asset = chartProps?.symbol

  return (
    <div className="stage" style={colors}>
      <SignalsLine events={events} onPick={pick} />
      <div className="stage__body">
        <Favorites status={status} current={mode === 'asset' ? asset : null} onPick={pick} />
        <div className="stage__center">
          <div className="chartbar stage__bar">
            <div className="seg seg--small" role="radiogroup" aria-label="Show">
              <button type="button" role="radio" aria-checked={mode === 'all'} onClick={() => setMode('all')}>Open positions ({positions.length})</button>
              <button type="button" role="radio" aria-checked={mode === 'asset'} onClick={() => setMode('asset')}>{asset ? splitId(asset).symbol : 'One asset'}</button>
            </div>
            {choices.length > 1 && (
              <div className="seg seg--small chartbar__switch" role="radiogroup" aria-label="Chart">
                {choices.map((c) => <button key={c.id} type="button" role="radio" aria-checked={chart?.id === c.id} onClick={() => setChartId(c.id)}>{c.label}</button>)}
              </div>
            )}
            {chart?.tools?.()}
            <label className="stage__anim">Animations{' '}
              <select value={animation} onChange={(e) => setAnimation(e.target.value)}>
                {ANIMATIONS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </label>
          </div>
          {mode === 'all' && <PositionChips status={status} onPick={pick} />}
          {mode === 'asset' && status?.strategy?.label && <p className="stage__strategy">Strategy: <strong>{status.strategy.label}</strong>, {status.timeframe} candles</p>}
          <div className="stage__chart">
            {mode === 'all' && !positions.length
              ? <p className="stage__empty">No open positions. Pick a favorite, a signal or an asset to see it here.</p>
              : chart ? chart.draw()
                : <p className="stage__empty">{mode === 'all' ? 'No chart for open positions: switch on the Orbit view plugin (Plugins tab).' : 'No chart: switch on a chart plugin (Plugins tab).'}</p>}
            <div className="stage__magic" aria-live="polite">
              {animation !== 'off' && playing.map((e) => <Magic key={e.key} event={e} mode={animation} onDone={done} />)}
            </div>
          </div>
          {/* the shown asset's strategy and its options, as under the asset's own chart */}
          {mode === 'asset' && asset && (
            <AssetStrategy assetId={asset} pair={splitId(asset).symbol} current={status?.strategy?.name} busy={busy} onToast={onToast} onStrategies={onStrategies} onBacktest={onBacktest} />
          )}
        </div>
      </div>
    </div>
  )
}
