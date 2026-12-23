import { priceIn, pct, splitId, venueName, tone, dirSign } from '../format.js'
import { calendarText } from './Calendar.jsx'
import { useState } from 'react'
import { keepKnown, toggleId } from '../assetSelection.js'
import StrategyForSelected from './StrategyForSelected.jsx'
import { useSharedLocal } from '../hooks.js'
import { WATCH_SORTS, WATCH_SORT_KEY, WATCH_SHOW_KEY, WATCH_ERRORS_KEY, errorIds, filterAssets, orderAssets, showChoices } from '../watchOrder.js'

/**
 * The asset list. "Select" turns on check boxes: a click then picks assets instead of showing one, and the bar
 * under the list gives all the picked assets the same strategy (onApplyStrategy), or opens the Strategies tab
 * (onStrategies), which then sets the strategy, its options and its signals for all of them. The selection lives in
 * App.jsx (`picking` / `onPicking`, `picked` / `onPicked`), so the Strategies tab sees it too.
 * The Portfolio button on top (onPortfolio) shows the account value and the positions history on the board instead
 * of one asset; `portfolio` = that view is shown.
 * `rowParts` = plugin panels of the place 'asset-rating' (asset-ratings plugin): drawn under each asset's row,
 * each gets `assetId`, `status` and `onToast`.
 * The list is ordered by watchOrder.js: open positions on top, then by the last trade (or as added: the Order
 * choice, localStorage `bot-watch-sort`), and filtered by a search text (memory only) and the Show choice
 * (`bot-watch-show`); **Hide connection errors** (`bot-watch-errors`) leaves out the assets that could not load or
 * whose server is down, except one with an open position. Select works on the assets shown.
 * `boards` = plugin board views (place 'board-view'): `{ label, current, onShow }`, a button each under Portfolio.
 * `only` = the part picked in the Portfolio view (`{ label, keepAsset(id) }`, currency-portfolios plugin): only its
 * assets are listed, with a line that says so and its Show all (`onOnly(null)`).
 * `foldParts` = plugin panels of the place 'strategy-fold' (signals plugin): with one, the asset's strategy becomes
 * a fold-down under its row (StrategyFold), each part drawn only while it is open and given `assetId`, `strategy`,
 * `status`, `trades` (closed trades, format.js pairTrades) and `onToast`. Without one the strategy is plain text.
 */
export default function Watchlist({ symbols: allSymbols, positions, selected, onSelect, onAdd, onApplyStrategy, onStrategies, picking = false, onPicking, picked = [], onPicked, busy, portfolio = false, onPortfolio, openPositions = 0, rowParts = [], foldParts = [], trades = [], status = null, onToast, boards = [], only = null, onOnly }) {
  const symbols = only ? allSymbols.filter((s) => only.keepAsset(s.symbol)) : allSymbols
  const posBy = Object.fromEntries((positions || []).map((p) => [p.symbol, p]))
  const setPicking = onPicking
  const setPicked = onPicked
  const [sort, setSort] = useSharedLocal(WATCH_SORT_KEY, 'recent')
  const [show, setShow] = useSharedLocal(WATCH_SHOW_KEY, 'all')
  const [text, setText] = useState('')
  const choices = showChoices(symbols)
  const showing = choices.some((c) => c.value === show) ? show : 'all' // a kind no asset has any more = all
  const [errors, setErrors] = useSharedLocal(WATCH_ERRORS_KEY, 'show')
  const broken = errorIds(symbols, status?.connections)
  const hiding = errors === 'hide'
  const shown = filterAssets(orderAssets(symbols, { positions, trades, sort }), { text, show: showing, positions, hide: hiding ? broken : null })
  const filtered = text.trim() !== '' || showing !== 'all'
  const hiddenErrors = hiding ? filterAssets(symbols, { positions }).length - filterAssets(symbols, { positions, hide: broken }).length : 0
  const order = shown.map((s) => s.symbol)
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
        {onApplyStrategy && onPicking && allSymbols.length > 1 && (
          <button type="button" className="linklike" aria-pressed={picking} onClick={() => (picking ? stop() : setPicking(true))}>
            {picking ? 'Done' : 'Select'}
          </button>
        )}
      </div>
      {only && (
        <span className="watch__count watch__only">
          {symbols.length} of {allSymbols.length} assets: {only.label}{' '}
          <button type="button" className="linklike" onClick={() => onOnly(null)}>Show all</button>
        </span>
      )}
      {symbols.length > 1 && (
        <div className="watch__tools">
          <input type="search" className="watch__search" placeholder="Find an asset" aria-label="Find an asset (symbol, platform or strategy)"
            value={text} onChange={(e) => setText(e.target.value)} />
          <label className="watch__pick">Show{' '}
            <select value={showing} onChange={(e) => setShow(e.target.value)}>
              {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
          <label className="watch__pick">Order{' '}
            <select value={sort} onChange={(e) => setSort(e.target.value)} title="Assets with an open position are always on top">
              {WATCH_SORTS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
          <label className="check watch__errors" title="Assets that could not load, or whose server is down. One with an open position is always shown.">
            <input type="checkbox" checked={hiding} onChange={(e) => setErrors(e.target.checked ? 'hide' : 'show')} />
            Hide connection errors{broken.size ? ` (${broken.size})` : ''}
          </label>
          {hiddenErrors > 0 && !filtered && (
            <span className="watch__count">
              {hiddenErrors} with a connection error hidden{' '}
              <button type="button" className="linklike" onClick={() => setErrors('show')}>Show them</button>
            </span>
          )}
          {filtered && (
            <span className="watch__count">
              {shown.length} of {symbols.length} shown{' '}
              <button type="button" className="linklike" onClick={() => { setText(''); setShow('all') }}>Show all</button>
            </span>
          )}
        </div>
      )}
      {picking && (
        <div className="watch__picktools">
          <span>{chosen.length} of {order.length} selected</span>
          <button type="button" className="linklike" onClick={() => setPicked(chosen.length === order.length ? [] : order)}>
            {chosen.length === order.length ? 'Select none' : 'Select all'}
          </button>
        </div>
      )}
      <ul className="watch__list">
        {shown.length === 0 && symbols.length > 0 && <li className="watch__none">No asset matches.</li>}
        {shown.map((s) => {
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
        ? <StrategyForSelected ids={chosen} busy={busy} onApply={async (name, label) => { await onApplyStrategy(chosen, name, label) }} onStrategies={onStrategies} />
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
