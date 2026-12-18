/**
 * Pure helpers for the Signals tab (SignalsTab.jsx): one card per signal for one strategy, with its reaction, its
 * options (changed ones marked), what it did in the closed trades of that strategy's assets (or of every asset),
 * and the open positions it is acting on now. The trade rules are the fold-down's (foldStats.js).
 */
import { currencyFor } from '../../../../client/src/format.js'
import { DEFAULTS, OPTIONS, REACTIONS, SIGNAL_LIST } from '../options.js'
import { nowText, statsOf, valueText } from './foldStats.js'

const BY_KEY = Object.fromEntries(OPTIONS.map((o) => [o.key, o]))
const OFF = ['off', 'ignore']

/** The ids of the assets that use strategy `name` now (status.symbols[]: { symbol = asset id, strategy }), or null for every asset. */
export function assetsOf(symbols = [], name = null) {
  if (!name) return null
  return new Set(symbols.filter((s) => s.strategy?.name === name).map((s) => s.symbol))
}

/** The closed trades this signal acted on, among the assets in `ids` (null = every asset). */
export function signalTrades(sig, trades = [], ids = null) {
  return trades.filter((t) => (!ids || ids.has(t.symbol)) && (
    t.signal === sig.label || (sig.id === 'sell' && !t.signal && t.reason === 'signal')
  ))
}

/** Net profit per currency sign ({ '$': 12.5, '€': -3 }): assets in different currencies are not added up. */
export function netByCurrency(list = []) {
  const out = {}
  for (const t of list) {
    const sign = currencyFor(t.symbol, t.ccy)
    out[sign] = (out[sign] || 0) + (Number(t.pnl) || 0)
  }
  return out
}

/** Which reaction a value means, with its explanation (REACTIONS), or null. */
export const reactionOf = (value) => REACTIONS.find((r) => r.value === value) || null

/**
 * The cards for one strategy: `values` = its option values now (defaults < bot.config.json < saved), `trades` =
 * closed trades (pairTrades), `ids` = the assets whose trades count (null = every asset), `positions` = the
 * status's open positions, `names` = asset id -> shown name.
 */
export function signalCards({ values = {}, trades = [], ids = null, positions = [], names = {} } = {}) {
  return SIGNAL_LIST.map((sig) => {
    const [reactionKey, ...rest] = sig.keys
    const reaction = values[reactionKey] ?? DEFAULTS[reactionKey]
    const list = signalTrades(sig, trades, ids)
    return {
      id: sig.id,
      label: sig.label,
      description: sig.description,
      on: !OFF.includes(reaction),
      reaction: valueText(reactionKey, reaction),
      reactionText: reactionOf(reaction)?.text || null,
      options: sig.keys.map((k) => ({
        key: k,
        label: BY_KEY[k]?.label ?? k,
        hint: BY_KEY[k]?.hint || '',
        value: valueText(k, values[k] ?? DEFAULTS[k]),
        default: valueText(k, DEFAULTS[k]),
        changed: values[k] !== undefined && values[k] !== DEFAULTS[k],
      })),
      extra: rest.length,
      stats: statsOf(list),
      net: netByCurrency(list),
      now: positions
        .filter((p) => !ids || ids.has(p.symbol))
        .map((p) => ({ symbol: p.symbol, name: names[p.symbol] || p.symbol, text: nowText(sig, p) }))
        .filter((x) => x.text),
    }
  })
}

/** The line on top: how many signals are on, in how many closed trades they acted, net per currency. */
export function summaryOf(cards = []) {
  const on = cards.filter((c) => c.on).length
  const acted = cards.reduce((n, c) => n + c.stats.trades, 0)
  const net = {}
  for (const c of cards) for (const [sign, v] of Object.entries(c.net)) net[sign] = (net[sign] || 0) + v
  return { on, total: cards.length, acted, net, now: cards.reduce((n, c) => n + c.now.length, 0) }
}
