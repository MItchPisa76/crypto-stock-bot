import { useMemo, useState } from 'react'
import { useLocalState, useSharedLocal } from '../hooks.js'
import { TRAILING_KEY, trailingToolOn } from '../trailing.js'
import AccountHistory from './AccountHistory.jsx'
import { tradeKey } from '../ledger.js'
import LedgerTable from './LedgerTable.jsx'
import { twinsByKey } from './TwinNotes.jsx'

/**
 * The Portfolio view (the Portfolio button above the asset list): the account value chart on top, then one table
 * with the open positions and the closed trades. The chart's trade dots and the table rows are linked: pointing at
 * one marks the other, a click on a dot finds its row. A click on a closed row draws that trade over its life in
 * place of the account chart when a plugin gives that chart (`tradeChart`, place 'portfolio-trade'), else the
 * account chart moves to its dot. Keys from ledger.js tradeKey.
 * `charts` = plugin charts for this view (place 'portfolio-chart', such as the Orbit): with any, a switch above the
 * chart picks Account value or one of them (kept in this browser, `bot-portfolio-chart`). They get `status`,
 * `selected`, `onSelect`, `onShowPosition` and `onOpenPosition` (`chartProps`).
 * `topParts` = plugin panels of the place 'portfolio-top' (currency-portfolios plugin), drawn above the chart. They get
 * `status`, `trades`, `only` and `onOnly({ label, keep(row), keepAsset(id) } | null)`: the table then shows only the rows kept, a plugin
 * chart and the assets list only the assets kept (the state is in App.jsx). The account value stays the whole account.
 * They also get `currencies` = the plugin panels of the place 'portfolio-currency' (currency-dollar, currency-euro).
 * `entryParts` = plugin panels of the place 'ledger-entry' (entry-euro plugin), drawn under each row's entry price.
 */
export default function Portfolio({ status, rawTrades, trades, busy, tradeChart, charts = [], chartProps = {}, onOpenPosition, onInspect, onClose, onShow, entryParts = [], topParts = [], only = null, onOnly, currencies = [] }) {
  const [chartId, setChartId] = useLocalState('bot-portfolio-chart', 'account')
  const [trailing, setTrailing] = useSharedLocal(TRAILING_KEY, 'on') // the Trailing stop tool above the table (also the position dialog)
  const trailingOn = trailingToolOn(trailing)
  const plugin = charts.find((c) => c.label === chartId) // by label: they all share the place id; undefined = Account value (also when that plugin is off)
  const [hover, setHover] = useState(null) // key pointed at, on the chart or in the table
  const [pinned, setPinned] = useState(null) // key last clicked (dot or row): stays marked until another is clicked
  const marked = hover || pinned
  const [picked, setPicked] = useState(null) // key of a dot clicked: the table scrolls to its row
  const [focus, setFocus] = useState(null) // { key, time } of a row clicked: the chart moves to its dot
  const [shown, setShown] = useState(null) // the closed row whose own chart is shown
  const pickRow = (r) => {
    setPinned(r.key)
    if (r.kind !== 'closed' || !r.closedAt) return
    if (tradeChart && r.openedAt) setShown(r)
    else setFocus({ key: r.key, time: r.closedAt })
  }
  const kept = (list) => (only ? list.filter(only.keep) : list)
  const keptPositions = kept(status.positions || [])
  const keptTrades = kept(trades)
  // the plugin charts draw the picked part only; the same object while nothing changed, so they redraw on new prices only
  const chartStatus = useMemo(() => (only ? { ...status, symbols: (status.symbols || []).filter((s) => only.keepAsset(s.symbol)), positions: (status.positions || []).filter(only.keep) } : status), [status, only])
  // a dot clicked on the account chart: its row must be in the table, so a pick that hides it is cleared
  const pickDot = (key) => {
    if (only && !keptTrades.some((t) => tradeKey(t.symbol, t.exitAt ?? t.exitTime) === key)) onOnly(null)
    setPinned(key)
    setPicked(key)
  }
  const back = () => { if (shown) setFocus({ key: shown.key, time: shown.closedAt }); setShown(null) }
  const Chart = tradeChart?.Component
  const pick = (id) => { setShown(null); setChartId(id) }
  return (
    <div className="portfolio">
      {topParts.map((P) => <P.Component key={P.label} status={status} trades={trades} only={only} onOnly={onOnly} currencies={currencies} />)}
      {charts.length > 0 && (
        <div className="seg chartbar__switch portfolio__switch" role="radiogroup" aria-label="Portfolio chart">
          <button type="button" role="radio" aria-checked={!plugin && !shown} onClick={() => pick('account')}>Account value</button>
          {charts.map((c) => (
            <button key={c.label} type="button" role="radio" aria-checked={plugin === c && !shown} onClick={() => pick(c.label)}>{c.label}</button>
          ))}
        </div>
      )}
      {shown && Chart ? <Chart trade={shown} onBack={back} /> : plugin ? <plugin.Component status={chartStatus} {...chartProps} /> : (
        <AccountHistory
          status={status} trades={rawTrades}
          highlight={marked} focus={focus}
          onTradeHover={setHover} onTradePick={pickDot}
        />
      )}
      <div className="positions__bar portfolio__bar">
        <h3 className="portfolio__title">Positions history{only && <span className="portfolio__only">: {only.label} <button type="button" className="linklike" onClick={() => onOnly(null)}>Show all</button></span>}</h3>
        <button className="btn btn--small" aria-pressed={trailingOn} onClick={() => setTrailing(trailingOn ? 'off' : 'on')}
          title="A Trailing chip next to the stop of a position whose trailing stop is on (point at it: since when)">Trailing stop</button>
        <button className="btn btn--small" onClick={onOpenPosition}>Open a position</button>
      </div>
      {tradeChart && <p className="group__hint">Click a closed trade to see its price from the open to the close.</p>}
      {only && !keptPositions.length && !keptTrades.length ? <div className="empty">{only.ids?.length === 0 ? 'Pick a currency above to see its positions.' : 'No positions or trades here.'}</div> : <LedgerTable
        positions={keptPositions} trades={keptTrades} symbols={status.symbols} twins={twinsByKey(status)}
        currentStop={!!status.stopDisplay?.table} trailingMark={trailingOn} busy={busy}
        highlight={shown?.key || marked} picked={picked}
        onHover={setHover} onPick={pickRow}
        onInspect={onInspect} onClose={onClose} onShow={onShow} entryParts={entryParts}
      />}
    </div>
  )
}
