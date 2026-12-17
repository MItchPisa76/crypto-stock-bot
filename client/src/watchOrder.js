/**
 * Order and filter of the assets list (components/Watchlist.jsx). Pure, so they are tested in test/watch_order.test.js.
 *
 * Order "recent" (default): assets with an open position first (newest open first), then the others by their last
 * trade (newest first: a closed trade's close, or an open's buy), then the ones never traded, in the saved order.
 * Order "added": the saved order, but open positions still on top.
 */
import { venueName } from './format.js'
import { assetHealth } from './marketState.js'

export const WATCH_SORTS = [
  { value: 'recent', label: 'Last trade' },
  { value: 'added', label: 'As added' },
]
export const WATCH_SORT_KEY = 'bot-watch-sort'
export const WATCH_SHOW_KEY = 'bot-watch-show'
export const WATCH_ERRORS_KEY = 'bot-watch-errors' // 'hide' = assets with a connection error are left out

/**
 * The assets with a connection error: it could not be loaded (`error`), or its market-data server is down
 * (status.connections, marketState.js assetHealth). A closed market or a slow answer is not an error.
 */
export function errorIds(symbols = [], connections = null) {
  return new Set(symbols.filter((s) => s.error || assetHealth(connections, s.symbol)?.state === 'down').map((s) => s.symbol))
}

/** `{ assetId: time }` of each asset's last trade: closed trades (pairTrades) by close, open positions by open. */
export function lastTradeTimes(trades = [], positions = []) {
  const out = {}
  const keep = (id, t) => { if (id && t && !(out[id] >= t)) out[id] = t }
  for (const t of trades) keep(t.symbol, t.exitAt ?? t.exitTime ?? t.entryTime)
  for (const p of positions) keep(p.symbol, p.openedAt)
  return out
}

/** The assets in list order. `symbols` = status.symbols (the saved order). */
export function orderAssets(symbols = [], { positions = [], trades = [], sort = 'recent' } = {}) {
  const opened = Object.fromEntries(positions.map((p) => [p.symbol, p.openedAt || 0]))
  const last = lastTradeTimes(trades, positions)
  const place = new Map(symbols.map((s, i) => [s.symbol, i]))
  const isOpen = (s) => s.symbol in opened
  return [...symbols].sort((a, b) => {
    if (isOpen(a) !== isOpen(b)) return isOpen(a) ? -1 : 1
    if (isOpen(a)) return (opened[b.symbol] - opened[a.symbol]) || (place.get(a.symbol) - place.get(b.symbol))
    if (sort === 'recent') {
      const ta = last[a.symbol] || 0
      const tb = last[b.symbol] || 0
      if (ta !== tb) return tb - ta
    }
    return place.get(a.symbol) - place.get(b.symbol)
  })
}

/** What the Show choice offers: always All, In position and With a signal; a kind only when some asset has it. */
export function showChoices(symbols = []) {
  const kinds = [['crypto', 'Crypto'], ['stock', 'Stocks'], ['forex', 'Forex'], ['cfd', 'CFDs']]
  const has = new Set(symbols.map((s) => s.type))
  return [
    { value: 'all', label: 'All' },
    { value: 'open', label: 'In position' },
    { value: 'signal', label: 'With a signal' },
    ...kinds.filter(([k]) => has.has(k)).map(([value, label]) => ({ value, label })),
  ]
}

/** The text an asset is found by: its symbol, platform name and strategy. */
const searchText = (s) => [s.symbol, venueName(String(s.symbol).split(':')[0]), s.strategy?.label].filter(Boolean).join(' ').toLowerCase()

/**
 * The assets that pass the filter. `text` = words that must all appear (symbol, platform, strategy);
 * `show` = all | open | signal | a kind (crypto, stock, forex, cfd). An unknown `show` lets everything through.
 * `hide` = ids left out (the connection errors when that choice is on); an asset with an open position stays.
 */
export function filterAssets(symbols = [], { text = '', show = 'all', positions = [], hide = null } = {}) {
  const words = String(text).toLowerCase().split(/\s+/).filter(Boolean)
  const open = new Set(positions.map((p) => p.symbol))
  const kinds = ['crypto', 'stock', 'forex', 'cfd']
  return symbols.filter((s) => {
    if (hide?.has(s.symbol) && !open.has(s.symbol)) return false
    if (show === 'open' && !open.has(s.symbol)) return false
    if (show === 'signal' && !(s.lastSignal && s.lastSignal !== 'hold')) return false
    if (kinds.includes(show) && s.type !== show) return false
    const found = searchText(s)
    return words.every((w) => found.includes(w))
  })
}
