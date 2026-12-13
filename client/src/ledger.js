// One table for open positions and closed trades (the Portfolio view): rows, filters and sorting.
// Pure helpers, tested in test/ledger.test.js.
import { dirSign, splitId } from './format.js'

/**
 * The key that ties a closed trade to its dot on the account value chart: asset and the clock time it closed.
 * Paper trades carry that time as `at`; `time` is the candle's (up to a candle earlier).
 */
export const tradeKey = (symbol, closedAt) => `${symbol}|${closedAt}`

/**
 * The rows: open positions first (with the latest price), then the closed trades from pairTrades (newest first).
 * Every row has the same fields, so one set of filters and one sort work on both.
 */
export function ledgerRows(positions = [], trades = [], lastPrice = {}) {
  const open = positions.map((p) => {
    const now = lastPrice[p.symbol] ?? null
    const pnl = now === null ? null : (now - p.entry) * p.qty * dirSign(p)
    return {
      kind: 'open', key: `open|${p.symbol}`, symbol: p.symbol, asset: splitId(p.symbol).symbol, short: !!p.short, live: !!p.live, manual: !!p.manual,
      openedAt: p.openedAt ?? null, closedAt: null, entry: p.entry, exit: now, qty: p.qty, leverage: p.leverage || 1,
      pnl, pnlPct: now === null ? null : ((now - p.entry) / p.entry) * 100 * (p.leverage || 1) * dirSign(p),
      fees: p.entryFee ?? null, reason: null, position: p,
      // profit before fees, and net = after the buy fee and about what selling now would cost
      gross: pnl, net: pnl === null ? null : pnl - (p.entryFee || 0) - (p.sellFee || 0),
    }
  })
  const closed = trades.map((t) => ({
    kind: 'closed', key: tradeKey(t.symbol, t.exitAt ?? t.exitTime), symbol: t.symbol, asset: splitId(t.symbol).symbol, short: !!t.short, live: !!t.live, manual: false,
    openedAt: t.entryTime, closedAt: t.exitAt ?? t.exitTime, entry: t.entry, exit: t.exit, qty: t.qty, leverage: t.leverage || 1,
    pnl: t.pnl, pnlPct: t.pnlPct * (t.leverage || 1), fees: t.fees ?? null, reason: t.reason, trade: t,
    // a closed trade's pnl is already after both fees: before fees = pnl + fees
    gross: t.pnl === null || t.pnl === undefined ? null : t.pnl + (t.fees || 0), net: t.pnl ?? null,
  }))
  return [...open, ...closed]
}

export const FILTER_DEFAULTS = Object.freeze({ status: 'all', asset: 'all', side: 'all', result: 'all' })

/** Keep the rows that pass every filter: status open/closed, one asset, long/short, win/loss. */
export function filterRows(rows, f = FILTER_DEFAULTS) {
  return rows.filter((r) => (f.status === 'all' || r.kind === f.status)
    && (f.asset === 'all' || r.symbol === f.asset)
    && (f.side === 'all' || (f.side === 'short') === r.short)
    && (f.result === 'all' || (r.pnl !== null && (f.result === 'win' ? r.pnl > 0 : r.pnl <= 0))))
}

/** The columns that can be sorted, and the value each sorts by. */
export const SORTS = {
  asset: (r) => r.asset,
  opened: (r) => r.openedAt ?? 0,
  closed: (r) => r.closedAt ?? Infinity, // open rows count as the newest
  pnl: (r) => r.gross ?? r.pnl ?? 0, // the Profit column: before fees
  net: (r) => r.net ?? 0,
  pnlPct: (r) => r.pnlPct ?? 0,
  fees: (r) => r.fees ?? 0,
}

/** Sorted copy. `sort` = { col, dir: 'asc'|'desc' }; none = open first, then the newest closed. Ties keep their order. */
export function sortRows(rows, sort) {
  if (!sort?.col || !SORTS[sort.col]) return rows.slice()
  const by = SORTS[sort.col]
  const k = sort.dir === 'asc' ? 1 : -1
  return rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => {
    const va = by(a)
    const vb = by(b)
    if (va < vb) return -k
    if (va > vb) return k
    return i - j
  }).map(([r]) => r)
}

/** Clicking a header: a new column starts descending (biggest / newest first); the same column flips; a third click clears. */
export function nextSort(sort, col) {
  if (sort?.col !== col) return { col, dir: col === 'asset' ? 'asc' : 'desc' }
  const first = col === 'asset' ? 'asc' : 'desc'
  return sort.dir === first ? { col, dir: first === 'asc' ? 'desc' : 'asc' } : null
}

/** The assets that appear in the rows, for the asset filter. */
export const assetsIn = (rows) => [...new Map(rows.map((r) => [r.symbol, r.asset])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
