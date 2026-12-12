import { useState } from 'react'
import AccountHistory from './AccountHistory.jsx'
import LedgerTable from './LedgerTable.jsx'
import { twinsByKey } from './TwinNotes.jsx'

/**
 * The Portfolio view (the Portfolio button above the asset list): the account value chart on top, then one table
 * with the open positions and the closed trades. The chart's trade dots and the table rows are linked: pointing at
 * one marks the other, a click on a dot finds its row. A click on a closed row draws that trade over its life in
 * place of the account chart when a plugin gives that chart (`tradeChart`, place 'portfolio-trade'), else the
 * account chart moves to its dot. Keys from ledger.js tradeKey.
 */
export default function Portfolio({ status, rawTrades, trades, busy, tradeChart, onOpenPosition, onInspect, onClose, onShow }) {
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
  const back = () => { if (shown) setFocus({ key: shown.key, time: shown.closedAt }); setShown(null) }
  const Chart = tradeChart?.Component
  return (
    <div className="portfolio">
      {shown && Chart ? <Chart trade={shown} onBack={back} /> : (
        <AccountHistory
          status={status} trades={rawTrades}
          highlight={marked} focus={focus}
          onTradeHover={setHover} onTradePick={(key) => { setPinned(key); setPicked(key) }}
        />
      )}
      <div className="positions__bar portfolio__bar">
        <h3 className="portfolio__title">Positions history</h3>
        <button className="btn btn--small" onClick={onOpenPosition}>Open a position</button>
      </div>
      {tradeChart && <p className="group__hint">Click a closed trade to see its price from the open to the close.</p>}
      <LedgerTable
        positions={status.positions || []} trades={trades} symbols={status.symbols} twins={twinsByKey(status)}
        currentStop={!!status.stopDisplay?.table} busy={busy}
        highlight={shown?.key || marked} picked={picked}
        onHover={setHover} onPick={pickRow}
        onInspect={onInspect} onClose={onClose} onShow={onShow}
      />
    </div>
  )
}
