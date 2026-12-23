// How numbers and times are written. Nothing set (the default) = this browser's own way, as always.
// A display plugin may set them (setDisplayFormat); the page shows them at its next update.
let numberLocale // numbers only (money, prices, percentages), e.g. 'de-DE' = 1.234,56; undefined = the browser's (dates keep the browser's language)
let hour12 // true = 2:05 PM, false = 14:05, undefined = the browser's

/** Set how numbers and times are written: { locale, hour12 }; undefined = the browser's way. */
export function setDisplayFormat({ locale, hour12: h12 } = {}) {
  numberLocale = locale || undefined
  hour12 = typeof h12 === 'boolean' ? h12 : undefined
}
const timeOpts = (o) => (hour12 === undefined ? o : { ...o, hour12 })

/** A time (or date and time) with the clock choice: `opts` as for toLocaleString; none = date and time. */
export const localTime = (ts, opts) => new Date(ts).toLocaleString([], timeOpts(opts))

/** A plain number with the number choice; `fallback` = the locale used when there is none (e.g. 'en-US' for counts). */
export const localNumber = (v, opts, fallback) => Number(v).toLocaleString(numberLocale ?? fallback, opts)

export const money = (v, d = 2) =>
  v === null || v === undefined || Number.isNaN(v)
    ? '–'
    : Number(v).toLocaleString(numberLocale, { minimumFractionDigits: d, maximumFractionDigits: d })

export const price = (v) => {
  if (v === null || v === undefined || Number.isNaN(v)) return '–'
  const a = Math.abs(v)
  const d = a >= 1000 ? 2 : a >= 10 ? 3 : a >= 1 ? 5 : 6 // currency pairs need 5 decimals
  return Number(v).toLocaleString(numberLocale, { minimumFractionDigits: 2, maximumFractionDigits: d })
}

export const pct = (v, d = 2, sign = false) =>
  v === null || v === undefined || Number.isNaN(v)
    ? '–'
    : `${sign && v > 0 ? '+' : ''}${numberLocale ? Number(v).toLocaleString(numberLocale, { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false }) : Number(v).toFixed(d)}%`

export const signedMoney = (v) =>
  v === null || v === undefined ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${money(Math.abs(v))}`

/** Currency sign after the amount: 1,234.50 $, 99.00 €. Dollar stablecoins count as dollars. */
const SIGNS = { USD: '$', USDT: '$', USDC: '$', FDUSD: '$', BUSD: '$', DAI: '$', EUR: '€', EURC: '€', GBP: '£', JPY: '¥' }
export const currencySign = (code = 'USD') => SIGNS[String(code).toUpperCase()] || String(code).toUpperCase()

// Broker stocks know their currency from the instrument (saxo:SAP:xetr -> EUR); set from /api/config
const known = {}
export const registerCurrencies = (assets = []) => { for (const a of assets) if (a.currency) known[a.id] = a.currency }

/** The currency an asset is priced in: the part after "/" (BTC/EUR -> EUR), dollars for stocks. */
export const quoteOf = (id = '') => {
  if (known[id]) return known[id]
  const sym = splitId(id).symbol
  return sym.includes('/') ? sym.split('/').pop() : 'USD'
}

// The paper account's currency (ACCOUNT_CURRENCY), set from /api/config
let account = 'USD'
export const setAccountCurrency = (code) => { if (code) account = code }
export const accountCurrency = () => account

/** Account money: 1,234.50 $ (or € for a euro account) */
export const usd = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v) ? '–' : `${money(v, d)} ${currencySign(account)}`)
/** +12.30 $ / −4.10 $ */
export const signedUsd = (v) => (v === null || v === undefined ? '–' : `${signedMoney(v)} ${currencySign(account)}`)
/** A price or amount in an asset's own currency: 0.9123 € for BTC/EUR, 187.25 $ for AAPL. `ccy` overrides it. */
const signFor = (id, ccy) => currencySign(ccy || quoteOf(id))
/** The sign an asset's amounts are shown in ($, €): the Portfolio totals add only amounts of the same sign. */
export const currencyFor = signFor
export const priceIn = (v, id, ccy) => (v === null || v === undefined || Number.isNaN(v) ? '–' : `${price(v)} ${signFor(id, ccy)}`)
export const moneyIn = (v, id, d = 2, ccy) => (v === null || v === undefined || Number.isNaN(v) ? '–' : `${money(v, d)} ${signFor(id, ccy)}`)
export const signedIn = (v, id, ccy) => (v === null || v === undefined ? '–' : `${signedMoney(v)} ${signFor(id, ccy)}`)

export const tone = (v) => (v > 0 ? 'gain' : v < 0 ? 'loss' : '')

export const clock = (ts) =>
  ts ? new Date(ts).toLocaleTimeString([], timeOpts({ hour: '2-digit', minute: '2-digit' })) : '–'

export const dateTime = (ts) =>
  ts ? new Date(ts).toLocaleString([], timeOpts({ month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })) : '–'

export const day = (ts) =>
  ts ? new Date(ts).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : '–'

export const countdown = (ms) => {
  if (ms <= 0) return '0:00'
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** How long ago, in short words: "under a minute", "12 min", "3 h 12 min", "2 days 4 h". */
export const sinceText = (ms) => {
  const min = Math.floor(Math.max(0, ms) / 60_000)
  if (min < 1) return 'under a minute'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} h ${min % 60} min`
  const d = Math.floor(h / 24)
  return `${d} ${d === 1 ? 'day' : 'days'} ${h % 24} h`
}

const VENUES = { etoro: 'eToro', ibkr: 'Interactive Brokers', saxo: 'Saxo', webull: 'Webull', binance: 'Binance', bybit: 'Bybit', okx: 'OKX', kraken: 'Kraken', coinbase: 'Coinbase', kucoin: 'KuCoin', bitget: 'Bitget', gate: 'Gate', alpaca: 'Alpaca', oanda: 'OANDA' }
export const venueName = (v) => VENUES[v] || (v ? v[0].toUpperCase() + v.slice(1) : '')

export const splitId = (id) => {
  const i = id.indexOf(':')
  return i < 0 ? { venue: '', symbol: id } : { venue: id.slice(0, i), symbol: id.slice(i + 1) }
}

export const REASONS = {
  signal: 'Signal',
  'stop-loss': 'Stop-loss',
  'take-profit': 'Take-profit',
  'take-profit-run': 'Take-profit, after the rise',
  'trailing-stop': 'Trailing stop',
  liquidation: 'Liquidated',
  panic: 'Stopped by you',
  manual: 'Closed by you',
  'market-close': 'Market close',
  'end-of-test': 'End of test',
  'no-stop': 'Stop-loss failed',
  outside: 'Sold outside the bot',
}

/** +1 for a long, -1 for a short (trade-cfd plugin): a short gains when the price falls. */
export const dirSign = (p) => (p?.short ? -1 : 1)

/** The words for a signal or an order: a short opens by selling, a cover closes it by buying back. */
export const SIDE_WORD = { buy: 'Buy', sell: 'Sell', short: 'Short', cover: 'Cover' }

/** Pair raw buy/sell records into closed trades (newest first) and keep the open buys apart. */
export function pairTrades(raw) {
  const closed = []
  const open = {}
  for (const t of raw) {
    if (t.side === 'buy') open[t.symbol] = t
    else if (t.side === 'sell' && open[t.symbol]) {
      const e = open[t.symbol]
      closed.push({
        symbol: t.symbol, entryTime: e.time, exitTime: t.time, exitAt: t.at ?? t.time, entry: e.price, exit: t.price,
        qty: t.qty, pnl: t.pnl, pnlPct: ((t.price - e.price) / e.price) * 100 * dirSign(t), short: !!t.short, reason: t.reason, leverage: e.leverage, fees: (e.fee || 0) + (t.fee || 0), buyFee: e.fee ?? null, sellFee: t.fee ?? null, live: !!t.live, ccy: t.ccy,
        ...(e.costs || t.costs ? { buyCosts: e.costs ?? null, sellCosts: t.costs ?? null } : {}), // paper: the spread and slippage inside the two prices
        ...(t.signal ? { signal: t.signal, signalNote: t.signalNote } : {}), // the signal that sold it or moved the stop it hit
        ...(t.openedBy ? { openedBy: t.openedBy } : {}), // how it was opened (client/src/tradeSignals.js)
        ...(e.ccy ? { entryFx: e.fx } : {}), // broker stocks: the rate into account money the buy used
        ...(t.ccy ? { exitFx: t.fx } : {}), // and the sale's: its profit is in account money at this rate
        ...(t.signalStats ? { signalStats: t.signalStats } : {}), // the position signals' answers while it was open
      })
      delete open[t.symbol]
    }
  }
  return closed.reverse()
}

// the signal behind a stop or a sale (components/SignalWhy.jsx)
const firstUpper = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)

/** The note without the signal's name in front ("profit covers the fees: trailing stop 1%" -> "Trailing stop 1%"). */
export function noteText(signal, note) {
  if (!note || note === signal) return null
  const head = `${String(signal).toLowerCase()}: `
  return firstUpper(note.toLowerCase().startsWith(head) ? note.slice(head.length) : note)
}
