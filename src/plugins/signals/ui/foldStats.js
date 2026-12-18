/**
 * Pure helpers for the signals fold-down under an asset's strategy in the assets list (StrategyFold.jsx): each
 * signal with the reaction the asset uses now, its other values, and what it did in that asset's closed trades.
 * A trade carries `signal` = the signal's label when that signal sold it or moved the stop it hit (core
 * pairTrades). A plain sale by the strategy's sell signal (reaction "Sell") carries no signal: it counts for the
 * Sell signal here, by its trade reason 'signal'.
 */
import { DEFAULTS, OPTIONS, SIGNAL_LIST } from '../options.js'

const BY_KEY = Object.fromEntries(OPTIONS.map((o) => [o.key, o]))
const UNITS = { tightenPct: '%', trendPct: '%', dropPct: '%', stallPct: '%', feesTrailPct: '%', feesTrailEndPct: '%', trendMinutes: ' min', dropMinutes: ' min', stallHours: ' h' }
const OFF = ['off', 'ignore']

/** A value as the dashboard shows it: a choice by its label, a number with its unit. */
export function valueText(key, value) {
  if (value === undefined || value === null || value === '') return '–'
  const o = BY_KEY[key]
  if (o?.type === 'choice') return o.choices.find((c) => c.value === value)?.label ?? String(value)
  if (o?.type === 'bool') return value ? 'On' : 'Off'
  return `${value}${UNITS[key] || ''}`
}

/** The closed trades of `assetId` this signal acted on: sold by it, or ended at a stop it had moved. */
export function tradesOf(sig, assetId, trades = []) {
  return trades.filter((t) => t.symbol === assetId && (
    t.signal === sig.label || (sig.id === 'sell' && !t.signal && t.reason === 'signal')
  ))
}

/** Counts for one signal's trades: sold by it, stops it moved that were hit, net profit, won / lost, the last one. */
export function statsOf(list) {
  const sold = list.filter((t) => t.reason === 'signal').length
  const net = list.reduce((sum, t) => sum + (Number(t.pnl) || 0), 0)
  const last = list.reduce((m, t) => Math.max(m, t.exitAt ?? t.exitTime ?? 0), 0)
  return {
    trades: list.length,
    sold,
    stopHits: list.length - sold,
    net: list.length ? net : null,
    won: list.filter((t) => t.pnl > 0).length,
    lost: list.filter((t) => t.pnl < 0).length,
    last: last || null,
    ccy: list.find((t) => t.ccy)?.ccy,
  }
}

/** What the signal is doing to the asset's open position now, or null. */
export function nowText(sig, position) {
  if (!position) return null
  if (position.stopBy?.signal === sig.label) return 'Moved the stop of the open position'
  if (position.trailingBy === sig.label) return 'Trailing the open position'
  return null
}

/**
 * One row per signal for the fold-down. `values` = the asset's option values (GET /api/strategies `assets[].values`),
 * `trades` = closed trades (pairTrades), `position` = the asset's open position from the status, if any.
 */
export function signalRows({ assetId, values = {}, trades = [], position = null }) {
  return SIGNAL_LIST.map((sig) => {
    const [reactionKey, ...rest] = sig.keys
    const reaction = values[reactionKey] ?? DEFAULTS[reactionKey]
    return {
      id: sig.id,
      label: sig.label,
      on: !OFF.includes(reaction),
      reaction: valueText(reactionKey, reaction),
      details: rest.map((k) => `${BY_KEY[k]?.label ?? k} ${valueText(k, values[k] ?? DEFAULTS[k])}`),
      stats: statsOf(tradesOf(sig, assetId, trades)),
      now: nowText(sig, position),
    }
  })
}

/** The short line under a signal: "Sold 2, stop hit 1 · 2 won, 1 lost" or "Not used yet". Money is shown apart. */
export function statsText(s) {
  if (!s.trades) return 'Not used in a closed trade yet'
  const parts = []
  if (s.sold) parts.push(`sold ${s.sold}`)
  if (s.stopHits) parts.push(`stop hit ${s.stopHits}`)
  const head = parts.join(', ')
  return `${head[0].toUpperCase()}${head.slice(1)} · ${s.won} won, ${s.lost} lost`
}
