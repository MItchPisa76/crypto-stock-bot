/**
 * The live line of signals: what changed between two statuses (pure, tested in ../test). An event is
 * { key, kind, id, text, tone, at, animate } with kind 'signal' (a buy / sell / short signal on an asset), 'opened'
 * (a position appeared), 'stop' (a signal moved its stop), 'trailing' (its trailing stop started) or 'closed'.
 * `animate` = a signal changed what a position does: those get the Stage's animation.
 */
import { splitId } from '../../../../client/src/format.js'

const SIGNAL_WORD = { buy: 'Buy signal', sell: 'Sell signal', short: 'Short signal', cover: 'Cover signal' }
const TONE = { buy: 'gain', sell: 'loss', short: 'loss', cover: 'gain' }
const nameOf = (id) => splitId(id).symbol || id
const byId = (list) => Object.fromEntries((list || []).map((x) => [x.symbol, x]))

const event = (kind, id, text, tone, at, animate = false) => ({ key: `${kind}|${id}|${at}|${text}`, kind, id, text, tone, at, animate })

/** The signals showing now (one per asset with a buy, sell or short signal), for the line when the Stage opens. */
export function currentSignals(status, at = Date.now()) {
  return (status?.symbols || []).filter((s) => SIGNAL_WORD[s.lastSignal])
    .map((s) => event('signal', s.symbol, `${nameOf(s.symbol)}: ${SIGNAL_WORD[s.lastSignal].toLowerCase()}`, TONE[s.lastSignal], at))
}

/** The events between the previous status and this one; none for the first one. */
export function diffEvents(prev, next, at = Date.now()) {
  if (!prev || !next) return []
  const out = []
  const was = byId(prev.symbols)
  for (const s of next.symbols || []) {
    const before = was[s.symbol]?.lastSignal
    if (SIGNAL_WORD[s.lastSignal] && before !== s.lastSignal) out.push(event('signal', s.symbol, `${nameOf(s.symbol)}: ${SIGNAL_WORD[s.lastSignal].toLowerCase()}`, TONE[s.lastSignal], at))
  }
  const held = byId(prev.positions)
  const now = byId(next.positions)
  for (const p of next.positions || []) {
    const old = held[p.symbol]
    const name = nameOf(p.symbol)
    if (!old) { out.push(event('opened', p.symbol, `${name}: ${p.short ? 'short' : 'position'} opened`, 'gain', at, true)); continue }
    if (p.trailingSince && !old.trailingSince) out.push(event('trailing', p.symbol, `${name}: trailing stop on${p.trailingBy ? ` (${p.trailingBy})` : ''}`, 'warn', at, true))
    else if (p.stopBy && p.stop !== old.stop) out.push(event('stop', p.symbol, `${name}: ${p.stopBy.signal}, stop moved`, 'warn', at, true))
  }
  for (const p of prev.positions || []) {
    if (!now[p.symbol]) out.push(event('closed', p.symbol, `${nameOf(p.symbol)}: position closed`, 'loss', at, true))
  }
  return out
}

/** The line after adding new events: newest first, at most `max`, no repeats. */
export function keepEvents(list, added, max = 40) {
  const seen = new Set()
  return [...added.slice().reverse(), ...list].filter((e) => (seen.has(e.key) ? false : seen.add(e.key))).slice(0, max)
}
