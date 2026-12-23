import { useEffect, useMemo, useRef, useState } from 'react'
import { dateTime, moneyIn, pct, priceIn, signedIn, tone, REASONS } from '../format.js'
import { FILTER_DEFAULTS, PAGE_SIZE, PAGE_SIZES, assetsIn, carryFeeText, filterRows, ledgerRows, nextSort, pageOf, pageWith, reasonsIn, sortRows } from '../ledger.js'
import { useSharedLocal } from '../hooks.js'
import { StopCell } from './Tables.jsx'
import LedgerTotals from './LedgerTotals.jsx'
import SignalWhy from './SignalWhy.jsx'
import OpenClose from './OpenClose.jsx'
import { closedText, openedText, signalsSummary } from '../tradeSignals.js'

const PAGE_SIZE_KEY = 'bot-ledger-page-size' // this browser: rows per page

/** Under the stop or what ended it: how the position was opened and how many signals answered while it was open. */
function OpenedLine({ openedBy, short, stats }) {
  const opened = openedText(openedBy, short)
  const signals = signalsSummary(stats)
  if (!opened && !signals) return null
  return (
    <div className="cell__sub">
      {opened && <>opened by {opened.text.toLowerCase()}{opened.strategy ? ` (${opened.strategy})` : ''}</>}
      {opened && signals && ' · '}
      {signals}
    </div>
  )
}

const reasonTone = (r) => (r === 'stop-loss' || r === 'liquidation' ? 'chip--loss' : r === 'take-profit' || r === 'take-profit-run' ? 'chip--gain' : '')

/** One select of the filter bar. */
function Pick({ label, value, options, onChange }) {
  return (
    <label className="ledger__pick">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  )
}

/** A header that sorts: click = biggest first, again = the other way, a third time = back to the normal order. */
function SortTh({ col, sort, onSort, num, title, children }) {
  const on = sort?.col === col
  return (
    <th className={num ? 'num' : undefined} title={title} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="ledger__sort" onClick={() => onSort(nextSort(sort, col))}>
        {children}<span className="ledger__arrow" aria-hidden="true">{on ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</span>
      </button>
    </th>
  )
}

/** Under the table: which rows are shown, previous / next page and the page size. */
function Pager({ view, total, size, onPage, onSize }) {
  return (
    <div className="ledger__pager">
      <span>Rows {view.from}–{view.to} of {total}</span>
      <button type="button" className="btn btn--small btn--quiet" disabled={view.page <= 1} onClick={() => onPage(1)} title="First page">«</button>
      <button type="button" className="btn btn--small btn--quiet" disabled={view.page <= 1} onClick={() => onPage(view.page - 1)}>‹ Previous</button>
      <span aria-live="polite">Page {view.page} of {view.pages}</span>
      <button type="button" className="btn btn--small btn--quiet" disabled={view.page >= view.pages} onClick={() => onPage(view.page + 1)}>Next ›</button>
      <button type="button" className="btn btn--small btn--quiet" disabled={view.page >= view.pages} onClick={() => onPage(view.pages)} title="Last page">»</button>
      <label className="ledger__pick ledger__pick--inline">
        <span>Rows per page</span>
        <select value={size} onChange={(e) => onSize(Number(e.target.value))}>
          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
    </div>
  )
}

/**
 * The fees of a row, buy and sell apart (an open position's sell fee is what selling now would about cost), and an open
 * real position's overnight fees so far (eToro CFDs and shorts).
 */
function FeesCell({ r }) {
  const m = (v) => moneyIn(v, r.symbol, 2, r.trade?.ccy)
  if (r.buyFee === null && r.sellFee === null) return r.fees === null ? '–' : m(r.fees)
  return (
    <>
      {r.buyFee === null ? '–' : m(r.buyFee)} buy
      <div className="cell__sub">{r.sellFee === null ? '–' : `${r.kind === 'open' ? 'about ' : ''}${m(r.sellFee)}`} sell</div>
      {r.spread !== null && <div className="cell__sub" title="The bid/ask spread of the buy and the sell together: already inside the prices and the profit">{m(r.spread)} spread</div>}
      {r.carryFee !== null && r.carryFee !== undefined && <div className="cell__sub">{carryFeeText(r.carryFee, m)}</div>}
    </>
  )
}

/**
 * Open positions and closed trades in one table, with filters, sorting, pages and an Actions column.
 * `highlight` = the key of the row to mark (a dot pointed at on the account chart); `picked` = the key to scroll to.
 * onHover(key | null) / onPick(row) tell the chart which trade a row is; onInspect / onClose / onShow are the actions.
 * `twins` = real trades compared with their paper twin by key (live-twin plugin): a flagged one gets a Paper ≠ real mark.
 * `asset` = one asset id: only its rows, no Asset filter (the asset-positions plugin under the asset's chart).
 * `entryParts` = plugin panels of the place 'ledger-entry' (entry-euro plugin): drawn under each row's entry price, prop `row`.
 * The Chart button is there only with `onShow`.
 */
export default function LedgerTable({ positions = [], trades = [], symbols = [], twins = {}, currentStop = false, trailingMark = false, busy, highlight, picked, onHover, onPick, onInspect, onClose, onShow, asset = null, entryParts = [] }) {
  const [filters, setFilters] = useState(FILTER_DEFAULTS)
  const [sort, setSort] = useState(null)
  const last = useMemo(() => Object.fromEntries(symbols.map((s) => [s.symbol, s.lastPrice])), [symbols])
  const all = useMemo(() => filterRows(ledgerRows(positions, trades, last), { ...FILTER_DEFAULTS, asset: asset || 'all' }), [positions, trades, last, asset])
  const rows = useMemo(() => sortRows(filterRows(all, filters), sort), [all, filters, sort])
  const assets = useMemo(() => assetsIn(all), [all])
  const reasons = useMemo(() => reasonsIn(all), [all])
  const [sizeText, setSizeText] = useSharedLocal(PAGE_SIZE_KEY, String(PAGE_SIZE))
  const size = PAGE_SIZES.includes(Number(sizeText)) ? Number(sizeText) : PAGE_SIZE
  const [page, setPage] = useState(1)
  const view = pageOf(rows, page, size)

  // a dot clicked on the chart: show its row (clear a filter that hides it), go to its page and scroll to it
  const body = useRef(null)
  useEffect(() => {
    if (!picked) return
    if (!rows.some((r) => r.key === picked) && all.some((r) => r.key === picked)) { setFilters(FILTER_DEFAULTS); return }
    const at = pageWith(rows, picked, size)
    if (at && at !== view.page) { setPage(at); return }
    body.current?.querySelector(`[data-key="${CSS.escape(picked)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [picked, rows, all, size, view.page])

  // a new filter or order starts again on the first page
  const set = (k) => (v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1) }
  const sortBy = (s) => { setSort(s); setPage(1) }
  const filtered = Object.keys(FILTER_DEFAULTS).some((k) => filters[k] !== FILTER_DEFAULTS[k])

  if (!all.length) {
    return (
      <div className="empty">
        <strong>No positions or trades yet</strong>
        When the bot buys something, or you open a position yourself, it shows up here with its size, stop-loss and target, and stays here with its profit once it closes.
      </div>
    )
  }
  return (
    <>
      <div className="ledger__filters">
        <Pick label="Show" value={filters.status} onChange={set('status')} options={[['all', 'Open and closed'], ['open', 'Open only'], ['closed', 'Closed only']]} />
        {!asset && <Pick label="Asset" value={filters.asset} onChange={set('asset')} options={[['all', 'All assets'], ...assets]} />}
        <Pick label="Direction" value={filters.side} onChange={set('side')} options={[['all', 'Long and short'], ['long', 'Long'], ['short', 'Short']]} />
        <Pick label="Result" value={filters.result} onChange={set('result')} options={[['all', 'Gains and losses'], ['win', 'Gains'], ['loss', 'Losses']]} />
        <Pick label="Money" value={filters.money} onChange={set('money')} options={[['all', 'Paper and real'], ['paper', 'Paper'], ['real', 'Real money']]} />
        <Pick label="Ended by" value={filters.ended} onChange={set('ended')} options={[['all', 'Anything'], ...reasons.map((r) => [r, REASONS[r] || r])]} />
        {(filtered || sort) && <button type="button" className="linklike" onClick={() => { setFilters(FILTER_DEFAULTS); setSort(null); setPage(1) }}>Clear</button>}
        <span className="ledger__count">{rows.length} of {all.length}</span>
      </div>
      <LedgerTotals rows={rows} />
      {!rows.length ? <div className="empty">Nothing matches these filters.</div> : (
        <div className="tablewrap">
          <table className="ledger">
            <thead>
              <tr>
                <SortTh col="asset" sort={sort} onSort={sortBy}>Asset</SortTh>
                <SortTh col="opened" sort={sort} onSort={sortBy}>Opened</SortTh>
                <SortTh col="closed" sort={sort} onSort={sortBy}>Closed</SortTh>
                <th className="num">Size</th>
                <th className="num" title="Bought at (a short: sold at)">Entry</th>
                <th className="num" title="Now for an open position; sold at (a short: bought back at) for a closed trade">Now / exit</th>
                <SortTh col="pnl" sort={sort} onSort={sortBy} num title="Price move x size, before any fee">Trade profit</SortTh>
                <SortTh col="pnlPct" sort={sort} onSort={sortBy} num title="Change with the leverage">Change</SortTh>
                <SortTh col="fees" sort={sort} onSort={sortBy} num title="The buy fee and the sell fee (open: about what selling now would cost), and the spread, which is already inside the prices">Fees</SortTh>
                <SortTh col="net" sort={sort} onSort={sortBy} num title="Profit minus the fees. Open: also minus about what selling now would cost">Net profit</SortTh>
                <th title="Open: the stop-loss and target. Closed: what ended the trade">Stop, target / ended by</th>
                <th className="num">Actions</th>
              </tr>
            </thead>
            <tbody ref={body}>
              {view.rows.map((r) => (
                <tr
                  key={r.key} data-key={r.key}
                  className={`ledger__row${r.kind === 'open' ? ' ledger__row--open' : ''}${highlight === r.key ? ' ledger__row--on' : ''}`}
                  onMouseEnter={() => onHover?.(r.key)} onMouseLeave={() => onHover?.(null)}
                  onClick={(e) => { if (!e.target.closest('button')) onPick?.(r) }}
                >
                  <td>
                    <strong>{r.asset}</strong>
                    {r.short && <> <span className="chip chip--warn" title="Sold first, bought back to close: gains when the price falls">Short</span></>}
                    {r.live && <> <span className="chip chip--real">Real</span></>}
                    {twins[r.key]?.findings?.length > 0 && <> <span className="chip chip--warn" title={twins[r.key].findings[0].text}>Paper ≠ real</span></>}
                    {r.manual && <> <span className="chip">By you</span></>}
                  </td>
                  <td>{r.openedAt ? dateTime(r.openedAt) : '–'}</td>
                  <td>{r.kind === 'open' ? <span className="chip chip--gain">Open</span> : dateTime(r.closedAt)}</td>
                  <td className="num">{r.qty?.toFixed(r.qty < 1 ? 5 : 3) ?? '–'}</td>
                  <td className="num">{priceIn(r.entry, r.symbol)}{entryParts.map((P) => <P.Component key={P.id + P.label} row={r} />)}</td>
                  <td className="num">{priceIn(r.exit, r.symbol)}</td>
                  <td className={`num ${tone(r.gross)}`}>{signedIn(r.gross, r.symbol, r.trade?.ccy)}</td>
                  <td className={`num ${tone(r.gross)}`}>{pct(r.pnlPct, 1, true)}</td>
                  <td className="num"><FeesCell r={r} /></td>
                  <td className={`num ${tone(r.net)}`}><strong>{signedIn(r.net, r.symbol, r.trade?.ccy)}</strong></td>
                  <td>
                    {r.kind === 'open'
                      ? <>Stop <StopCell p={r.position} current={currentStop} trailing={trailingMark} />, target {r.position.takeProfit ? priceIn(r.position.takeProfit, r.symbol) : 'off'}{r.position.liquidation ? <div className="cell__sub">{r.leverage}x, liquidated near {priceIn(r.position.liquidation, r.symbol)}</div> : null}<OpenedLine openedBy={r.position.openedBy} short={r.short} stats={r.position.signalLog} /></>
                      : <><OpenClose what={closedText(r.trade)} chip={reasonTone(r.reason)} plain /><SignalWhy signal={r.trade?.signal} note={r.trade?.signalNote} /><OpenedLine openedBy={r.trade?.openedBy} short={r.short} stats={r.trade?.signalStats} /></>}
                  </td>
                  <td className="num ledger__actions">
                    <button type="button" className="btn btn--small btn--quiet" onClick={() => onInspect?.(r)} title="All the properties">Inspect</button>
                    {onShow && <button type="button" className="btn btn--small btn--quiet" onClick={() => onShow(r)} title="Show this asset in the chart above">Chart</button>}
                    {r.kind === 'open' && <button type="button" className="btn btn--small" disabled={busy} onClick={() => onClose?.(r)}>Close</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > PAGE_SIZES[0] && <Pager view={view} total={rows.length} size={size} onPage={setPage} onSize={(n) => { setSizeText(String(n)); setPage(1) }} />}
        </div>
      )}
    </>
  )
}
