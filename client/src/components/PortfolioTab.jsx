import { useState } from 'react'
import AccountHistory from './AccountHistory.jsx'
import LedgerTable from './LedgerTable.jsx'
import { twinsByKey } from './TwinNotes.jsx'

/**
 * The Portfolio tab: the account value chart on top, then one table with the open positions and the closed trades.
 * The chart's trade dots and the table rows are linked: pointing at one marks the other, a click on a dot finds its
 * row, a click on a row moves the chart to its dot. Keys from ledger.js tradeKey.
 */
export default function PortfolioTab({ status, rawTrades, trades, busy, onOpenPosition, onInspect, onClose, onShow }) {
  const [hover, setHover] = useState(null) // key pointed at, on the chart or in the table
  const [pinned, setPinned] = useState(null) // key last clicked (dot or row): stays marked until another is clicked
  const marked = hover || pinned
  const [picked, setPicked] = useState(null) // key of a dot clicked: the table scrolls to its row
  const [focus, setFocus] = useState(null) // { key, time } of a row clicked: the chart moves to its dot
  const pickRow = (r) => {
    setPinned(r.key)
    if (r.kind === 'closed' && r.closedAt) setFocus({ key: r.key, time: r.closedAt })
  }
  return (
    <div className="portfolio">
      <AccountHistory
        status={status} trades={rawTrades}
        highlight={marked} focus={focus}
        onTradeHover={setHover} onTradePick={(key) => { setPinned(key); setPicked(key) }}
      />
      <div className="positions__bar portfolio__bar">
        <h3 className="portfolio__title">Positions and trades</h3>
        <button className="btn btn--small" onClick={onOpenPosition}>Open a position</button>
      </div>
      <LedgerTable
        positions={status.positions || []} trades={trades} symbols={status.symbols} twins={twinsByKey(status)}
        currentStop={!!status.stopDisplay?.table} busy={busy}
        highlight={marked} picked={picked}
        onHover={setHover} onPick={pickRow}
        onInspect={onInspect} onClose={onClose} onShow={onShow}
      />
    </div>
  )
}
