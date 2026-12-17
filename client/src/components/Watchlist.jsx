import { priceIn, pct, splitId, venueName, tone, dirSign } from '../format.js'
import { calendarText } from './Calendar.jsx'
import { useState } from 'react'
import { keepKnown, toggleId } from '../assetSelection.js'
import StrategyForSelected from './StrategyForSelected.jsx'

/**
 * The asset list. "Select" turns on check boxes: a click then picks assets instead of showing one, and the bar
 * under the list gives all the picked assets the same strategy (onApplyStrategy).
 * The Portfolio button on top (onPortfolio) shows the account value and the positions history on the board instead
 * of one asset; `portfolio` = that view is shown.
 * `rowParts` = plugin panels of the place 'asset-rating' (asset-ratings plugin): drawn under each asset's row,
 * each gets `assetId`, `status` and `onToast`.
 * `boards` = plugin board views (place 'board-view'): `{ label, current, onShow }`, a button each under Portfolio.
 * `foldParts` = plugin panels of the place 'strategy-fold' (signals plugin): with one, the asset's strategy becomes
 * a fold-down under its row (StrategyFold), each part drawn only while it is open and given `assetId`, `strategy`,
 * `status`, `trades` (closed trades, format.js pairTrades) and `onToast`. Without one the strategy is plain text.
 */
export default function Watchlist({ symbols, positions, selected, onSelect, onAdd, onApplyStrategy, busy, portfolio = false, onPortfolio, openPositions = 0, rowParts = [], foldParts = [], trades = [], status = null, onToast, boards = [] }) {
  const posBy = Object.fromEntries((positions || []).map((p) => [p.symbol, p]))
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState([])
  const order = symbols.map((s) => s.symbol)
  const chosen = keepKnown(picked, order)
  const stop = () => { setPicking(false); setPicked([]) }
  const folds = foldParts.length > 0
  return (
    <nav className="watch" aria-label="Assets">
      {onPortfolio && (
        <button type="button" className="asset watch__portfolio" aria-current={portfolio} onClick={onPortfolio}>
          <span className="asset__name">Portfolio</span>
          <span className="asset__sub">Account value and positions history{openPositions ? `, ${openPositions} open` : ''}</span>
        </button>
      )}
      {boards.map((b) => (
        <button key={b.label} type="button" className="asset watch__portfolio watch__board" aria-current={b.current} onClick={b.onShow}>
          <span className="asset__name">{b.label}</span>
        </button>
      ))}
      <div className="watch__head">
        <h2 className="watch__title">Assets</h2>
        {onApplyStrategy && symbols.length > 1 && (
          <button type="button" className="linklike" aria-pressed={picking} onClick={() => (picking ? stop() : setPicking(true))}>
            {picking ? 'Done' : 'Select'}
          </button>
        )}
      </div>
      {picking && (
        <div className="watch__picktools">
          <span>{chosen.length} of {order.length} selected</span>
          <button type="button" className="linklike" onClick={() => setPicked(chosen.length === order.length ? [] : order)}>
            {chosen.length === order.length ? 'Select none' : 'Select all'}
          </button>
        </div>
      )}
      <ul className="watch__list">
        {symbols.map((s) => {
          const { venue, symbol } = splitId(s.symbol)
          const pos = posBy[s.symbol]
          const pnl = pos && s.lastPrice ? ((s.lastPrice - pos.entry) / pos.entry) * 100 * pos.leverage * dirSign(pos) : null
          return (
            <li key={s.symbol}>
              <button className={`asset${picking ? ' asset--picking' : ''}`} aria-current={!picking && selected === s.symbol}
                aria-pressed={picking ? chosen.includes(s.symbol) : undefined}
                onClick={() => (picking ? setPicked(toggleId(chosen, s.symbol, order)) : onSelect(s.symbol))}>
                {picking && <input type="checkbox" className="asset__check" checked={chosen.includes(s.symbol)} readOnly tabIndex={-1} aria-hidden="true" />}
                <span className={`dot ${s.error ? 'dot--off' : s.connected ? 'dot--on' : 'dot--warn'}`} aria-hidden="true" />
                <span className="asset__name">{symbol}{s.live && <> <span className="chip chip--real" title="Trades with real money">Real</span></>}</span>
                <span className="asset__price">{s.lastPrice ? priceIn(s.lastPrice, s.symbol) : '–'}</span>
                <span className="asset__sub">{venueName(venue)}, {s.timeframe}{s.strategy && !folds ? <>, <span className="asset__strategy" title="The strategy this asset trades with">{s.strategy.label}</span></> : null}</span>
                <span className="asset__tag">
                  {pos ? (
                    <span className={`chip chip--${pnl >= 0 ? 'gain' : 'loss'}`}>{pos.short ? 'Short' : 'In position'} {pct(pnl, 1, true)}</span>
                  ) : s.lastSignal === 'buy' && s.calendar && !s.calendar.allow ? (
                    <span className="chip chip--warn" title={calendarText(s.calendar)}>Buy signal, blocked</span>
                  ) : s.lastSignal === 'buy' ? (
                    <span className="chip chip--gain">Buy signal</span>
                  ) : s.lastSignal === 'sell' ? (
                    <span className="chip chip--loss">Sell signal</span>
                  ) : s.lastSignal === 'short' ? (
                    <span className="chip chip--loss">Short signal</span>
                  ) : (
                    <span className={tone(0)}>No signal</span>
                  )}
                </span>
                {s.lastSignal === 'buy' && !pos && calendarText(s.calendar) && <span className="asset__cal">{calendarText(s.calendar)}</span>}
                {s.error && <span className="asset__err">Could not load: {s.error}</span>}
              </button>
              {folds && s.strategy && !picking && <StrategyFold strategy={s.strategy} parts={foldParts} assetId={s.symbol} trades={trades} status={status} onToast={onToast} />}
              {!picking && rowParts.map((P) => <P.Component key={P.id + P.label} assetId={s.symbol} status={status} onToast={onToast} />)}
            </li>
          )
        })}
      </ul>
      {picking
        ? <StrategyForSelected ids={chosen} busy={busy} onApply={async (name, label) => { await onApplyStrategy(chosen, name, label) }} />
        : <div className="watch__add"><button className="btn btn--small" onClick={onAdd}>Add asset</button></div>}
    </nav>
  )
}

/** The asset's strategy as a fold-down under its row; the plugin parts inside are mounted only while it is open. */
function StrategyFold({ strategy, parts, ...props }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="asset__fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary title="The strategy this asset trades with, and its signals">
        <span className="asset__strategy">{strategy.label}</span>
      </summary>
      {open && parts.map((P) => <P.Component key={P.id + P.label} strategy={strategy} {...props} />)}
    </details>
  )
}
