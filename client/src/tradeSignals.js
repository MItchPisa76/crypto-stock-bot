// What opened a trade, what closed it and what the position signals did while it was open, in plain words.
// The fields come from the bot (src/strategy/tradeSignals.js): a position's `openedBy` / `signalLog`, a closing
// trade's `openedBy` / `signalStats`. Trades from before have neither: "–". Pure helpers, tested in
// test/trade_signals_ui.test.js.
import { REASONS } from './format.js'

const HOW = {
  signal: (short) => (short ? 'Short signal' : 'Buy signal'),
  approved: (short) => `${short ? 'Short' : 'Buy'} signal, approved by you`,
  manual: () => 'Opened by you',
}

/** "Buy signal" / "Buy signal, approved by you" / "Opened by you", with the strategy: { text, strategy } or null. */
export function openedText(openedBy, short = false) {
  const how = HOW[openedBy?.how]
  if (!how) return null
  return { text: how(short), strategy: openedBy.strategy?.label ?? null }
}

/**
 * The label the signals plugin gives the strategy's own sell when its reaction is "Sell" (backtest trades carry
 * it as `signal`; the bot leaves it out). Such a sale is the strategy's sell, not a position signal.
 */
const STRATEGY_SELL = 'Sell signal'

/** true when the strategy's own sell signal ended the trade (with or without the signals plugin answering "Sell"). */
export const strategySold = (t) => t?.reason === 'signal' && (!t.signal || t.signal === STRATEGY_SELL)

/**
 * What closed it: { text, strategy } where text is the trade reason in words, or the strategy's own sell
 * ("Sell signal" / "Buy-back signal") when a plain signal ended it; the position signal that sold it, or moved
 * the stop it hit, stays in `signal` / `signalNote` (shown next to it by SignalWhy).
 */
export function closedText(t) {
  if (!t?.reason) return null
  if (strategySold(t)) return { text: t.short ? 'Buy-back signal' : 'Sell signal', strategy: t.openedBy?.strategy?.label ?? null }
  return { text: REASONS[t.reason] || t.reason, strategy: null }
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** One line for a signal's counts: "12 times: stop moved 4 times, asked to sell once". */
export function countsText(e) {
  const parts = []
  if (e.moved) parts.push(`stop moved ${e.moved === 1 ? 'once' : `${e.moved} times`}`)
  if (e.sold) parts.push(`asked to sell${e.sold > 1 ? ` ${e.sold} times` : ''}`)
  if (e.kept) parts.push(`kept the position ${e.kept === 1 ? 'once' : `${e.kept} times`}`)
  return `${plural(e.fired, 'time')}${parts.length ? `: ${parts.join(', ')}` : ''}`
}

/** The signals' answers as rows, the most active first: [{ id, label, fired, moved, sold, kept, last, note, text }]. */
export function signalRows(stats) {
  return Object.entries(stats || {})
    .filter(([, e]) => e && e.fired > 0)
    .map(([id, e]) => ({ id, ...e, text: countsText(e) }))
    .sort((a, b) => b.fired - a.fired || (b.last ?? 0) - (a.last ?? 0))
}

/** "3 signals, 18 answers" for a table cell; null without any. */
export function signalsSummary(stats) {
  const rows = signalRows(stats)
  if (!rows.length) return null
  return `${plural(rows.length, 'signal')}, ${plural(rows.reduce((s, r) => s + r.fired, 0), 'answer')}`
}
