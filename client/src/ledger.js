// One table for open positions and closed trades (the Portfolio view): rows, filters and sorting.
// Pure helpers, tested in test/ledger.test.js.
import { bothSides } from './costs.js'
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
      // profit before fees, and net = after the buy fee, the overnight fees so far and about what selling now would cost
      buyFee: p.entryFee ?? null, sellFee: sellFeeEstimate(p, now), carryFee: carryFeeOf(p),
      spread: bothSides(p.costs, p.exitCosts, 'spread'), // already inside the prices, buy and sell together (null = not known)
      gross: pnl, net: pnl === null ? null : pnl - (p.entryFee || 0) - (carryFeeOf(p) || 0) - (sellFeeEstimate(p, now) || 0),
    }
  })
  const closed = trades.map((t) => ({
    kind: 'closed', key: tradeKey(t.symbol, t.exitAt ?? t.exitTime), symbol: t.symbol, asset: splitId(t.symbol).symbol, short: !!t.short, live: !!t.live, manual: false,
    openedAt: t.entryTime, closedAt: t.exitAt ?? t.exitTime, entry: t.entry, exit: t.exit, qty: t.qty, leverage: t.leverage || 1,
    pnl: t.pnl, pnlPct: t.pnlPct * (t.leverage || 1), fees: t.fees ?? null, reason: t.reason, trade: t,
    // a closed trade's pnl is already after both fees: before fees = pnl + fees
    gross: t.pnl === null || t.pnl === undefined ? null : t.pnl + (t.fees || 0), net: t.pnl ?? null,
    spread: bothSides(t.buyCosts, t.sellCosts, 'spread'),
    buyFee: t.buyFee ?? null, sellFee: t.sellFee ?? null, carryFee: null, // closed: the overnight fees are in the sell fee
  }))
  return [...open, ...closed]
}

export const FILTER_DEFAULTS = Object.freeze({ status: 'all', asset: 'all', side: 'all', result: 'all', money: 'all', ended: 'all' })

/**
 * Keep the rows that pass every filter: status open/closed, one asset, long/short, win/loss, paper/real money and
 * what ended a closed trade (`ended` = a trade reason; open positions have none, so they are left out by it).
 * A filter missing from `f` lets everything through.
 */
export function filterRows(rows, f = FILTER_DEFAULTS) {
  const is = (k, v) => !f[k] || f[k] === 'all' || f[k] === v
  return rows.filter((r) => is('status', r.kind)
    && is('asset', r.symbol)
    && is('side', r.short ? 'short' : 'long')
    && (!f.result || f.result === 'all' || (r.pnl !== null && (f.result === 'win' ? r.pnl > 0 : r.pnl <= 0)))
    && is('money', r.live ? 'real' : 'paper')
    && is('ended', r.reason))
}

/** The reasons that ended the closed rows, for the "Ended by" filter: [reason, ...] in first-seen order. */
export const reasonsIn = (rows) => [...new Set(rows.filter((r) => r.kind === 'closed' && r.reason).map((r) => r.reason))]

/** The page sizes of the table, and the one used until you pick another. */
export const PAGE_SIZES = [25, 50, 100]
export const PAGE_SIZE = 25

/**
 * One page of the rows: { rows, page, pages, from, to } with `page` counted from 1 and kept inside 1..pages,
 * `from` / `to` = the row numbers shown (1-based; 0 / 0 with no rows).
 */
export function pageOf(rows, page = 1, size = PAGE_SIZE) {
  const per = PAGE_SIZES.includes(Number(size)) ? Number(size) : PAGE_SIZE
  const pages = Math.max(1, Math.ceil(rows.length / per))
  const p = Math.min(pages, Math.max(1, Math.floor(Number(page)) || 1))
  const start = (p - 1) * per
  const shown = rows.slice(start, start + per)
  return { rows: shown, page: p, pages, from: shown.length ? start + 1 : 0, to: start + shown.length }
}

/** The page (from 1) that holds the row with this key, or null when it is not in the rows. */
export function pageWith(rows, key, size = PAGE_SIZE) {
  const i = rows.findIndex((r) => r.key === key)
  const per = PAGE_SIZES.includes(Number(size)) ? Number(size) : PAGE_SIZE
  return i < 0 ? null : Math.floor(i / per) + 1
}

/**
 * About what selling an open position now would cost. Paper positions carry it (executor sellFeeAt); a real-money
 * position only has the fee its buy paid, so the sale is taken at the same rate: buy fee x value now / value at the buy.
 * null when unknown.
 */
export function sellFeeEstimate(p, now) {
  if (p.sellFee > 0) return p.sellFee
  if (!(p.entryFee > 0) || !(now > 0) || !(p.entry > 0)) return null
  return p.entryFee * (now / p.entry)
}

/**
 * The fees a real position has been charged so far while open (eToro's overnight fees on CFDs and shorts, read by the
 * live desk; negative = money back, such as a dividend). null when there are none: paper positions never have any.
 */
export function carryFeeOf(p) {
  return Number.isFinite(p?.carryFee) && p.carryFee !== 0 ? p.carryFee : null
}

/** Words for carryFeeOf, `fmt` = the money format of the row. */
export function carryFeeText(fee, fmt) {
  return fee > 0 ? `${fmt(fee)} overnight so far` : `${fmt(-fee)} back so far (overnight, dividends)`
}

/**
 * Totals of the rows for the strip above the table: paper and real money apart, each currency apart (amounts are in
 * the asset's money, `signOf(row)` gives its sign), closed trades (done) and open positions (if sold now, fees
 * estimated) apart. -> [{ money: 'paper'|'real', sign, closed, open }], each part { count, gross, buyFees, sellFees,
 * carryFees, spread, net }; spread = what the spread cost, already inside the prices; carryFees = the overnight fees open real positions have been charged so far.
 */
export function ledgerTotals(rows = [], signOf = () => '') {
  const empty = () => ({ count: 0, gross: 0, buyFees: 0, sellFees: 0, carryFees: 0, spread: 0, net: 0 })
  const groups = new Map()
  for (const r of rows) {
    if (r.gross === null || r.gross === undefined) continue // an open position without a price yet
    const money = r.live ? 'real' : 'paper'
    const sign = signOf(r)
    const id = `${money}|${sign}`
    if (!groups.has(id)) groups.set(id, { money, sign, closed: empty(), open: empty() })
    const t = groups.get(id)[r.kind === 'open' ? 'open' : 'closed']
    t.count += 1
    t.gross += r.gross
    t.buyFees += r.buyFee || 0
    t.sellFees += r.sellFee || 0
    t.carryFees += r.carryFee || 0
    t.spread += r.spread || 0
    t.net += r.net ?? 0
  }
  return [...groups.values()].sort((a, b) => (a.money === b.money ? 0 : a.money === 'paper' ? -1 : 1))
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
