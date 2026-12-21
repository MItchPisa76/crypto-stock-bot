/**
 * The shown asset's positions: its open one and its closed trades, in the core positions table (the same one as
 * the Portfolio view), limited to this asset. Inspect and Close work as in the Portfolio view.
 */
import LedgerTable from '../../../../client/src/components/LedgerTable.jsx'
import { countsOf } from './counts.js'

export default function AssetPositions({ assetId, pair, status, trades = [], busy, trailingMark, onInspect, onClose, entryParts = [] }) {
  const positions = status?.positions || []
  const { open, closed } = countsOf(assetId, positions, trades)
  return (
    <section className="asset-positions" aria-labelledby="asset-positions-title">
      <div className="positions__bar portfolio__bar">
        <h3 className="portfolio__title" id="asset-positions-title">Positions of {pair || assetId}</h3>
        <span className="group__hint">{open} open, {closed} closed</span>
      </div>
      {open + closed === 0
        ? <div className="empty">No positions on {pair || assetId} yet.</div>
        : <LedgerTable
            asset={assetId} positions={positions} trades={trades} symbols={status?.symbols || []}
            currentStop={!!status?.stopDisplay?.table} trailingMark={trailingMark} busy={busy}
            onInspect={onInspect} onClose={onClose} entryParts={entryParts} />}
    </section>
  )
}
