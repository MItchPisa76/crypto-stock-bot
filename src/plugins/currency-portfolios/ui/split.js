/** Pure helpers of the split by currency (tested in ../test). */

// stablecoins count as the currency they follow, as in the rest of the dashboard ($ and € signs in format.js)
const SAME_AS = Object.freeze({ USDT: 'USD', USDC: 'USD', FDUSD: 'USD', BUSD: 'USD', DAI: 'USD', TUSD: 'USD', USDP: 'USD', EURC: 'EUR' })

/**
 * The groups shown, in order: `own` = the currencies with a card of their own [{ id: 'USD', label, ... }] (one plugin
 * each), then everything else together. A currency whose plugin is off is therefore counted in the last group.
 */
export const groupsFor = (own) => [...own, { id: 'other', label: own.length ? 'Other currencies' : 'All currencies' }]

/** The currency of a quote ('USDT' -> 'USD', 'EUR', 'GBP', 'BTC'). */
export function currencyOf(quote) {
  const q = String(quote || '').toUpperCase()
  return SAME_AS[q] || q
}

/** The id of the group a currency is in: its own, or 'other'. */
export const groupOf = (ccy, groups) => (groups.some((g) => g.id === ccy) ? ccy : 'other')

/** The paper cash each group shows: { USD: '5,000 $' }; two cashes in the same group are written together. */
export function cashByGroup(wallets, groups, text) {
  const out = {}
  for (const w of wallets) {
    const id = groupOf(w.ccy, groups)
    out[id] = out[id] ? `${out[id]} + ${text(w)}` : text(w)
  }
  return out
}

/**
 * The net profit of a table row in the asset's own currency. Broker stocks (`ccy` set) keep their fees, and once
 * closed their profit too, in account money: those are turned back with the rate of that trade.
 * null = not known (no price yet, or no rate to turn it back).
 */
export function netOf(row) {
  if (row.kind === 'closed') {
    if (row.net === null || row.net === undefined) return null
    if (!row.trade?.ccy) return row.net
    return row.trade.exitFx > 0 ? row.net / row.trade.exitFx : null
  }
  if (row.gross === null || row.gross === undefined) return null
  const fx = row.position?.ccy && row.position.fx > 0 ? row.position.fx : 1
  return row.gross - ((row.buyFee || 0) + (row.sellFee || 0) + (row.carryFee || 0)) / fx
}

const emptyLine = (ccy) => ({ ccy, open: 0, value: 0, openNet: 0, closed: 0, closedNet: 0, unknown: 0 })

/**
 * Split the rows (client/src/ledger.js ledgerRows) by currency: `groups` (groupsFor) with { lines, share } added.
 * Each line is one currency: `open` positions, their `value` now (size x price, the leverage included), `openNet`
 * if sold now, `closed` trades and their `closedNet`; `unknown` = rows left out of a sum (no price or rate yet).
 * `share` = the group's part (0-1) of the value of all the open positions, compared in euro with
 * `rates` = { CCY: { rate: euro per unit } }. Another currency without a rate is left out of the shares (its group
 * has none if nothing else is in it); without the dollar's rate, or with nothing open, every share is null.
 */
export function splitByCurrency(rows, groups, quoteOf, rates = {}) {
  const lines = new Map()
  for (const row of rows) {
    const ccy = currencyOf(quoteOf(row.symbol))
    if (!lines.has(ccy)) lines.set(ccy, emptyLine(ccy))
    const line = lines.get(ccy)
    const net = netOf(row)
    if (net === null) line.unknown += 1
    if (row.kind === 'open') {
      line.open += 1
      line.value += row.exit === null ? 0 : row.qty * row.exit
      line.openNet += net ?? 0
    } else {
      line.closed += 1
      line.closedNet += net ?? 0
    }
  }
  const all = [...lines.values()].sort((a, b) => a.ccy.localeCompare(b.ccy))
  const filled = groups.map((g) => ({ ...g, lines: all.filter((l) => groupOf(l.ccy, groups) === g.id) }))
  const rateOf = (l) => (l.ccy === 'EUR' ? 1 : rates[l.ccy]?.rate ?? null)
  const counted = (l) => l.value === 0 || rateOf(l) > 0
  const sum = (list) => list.filter(counted).reduce((s, l) => s + l.value * (rateOf(l) ?? 0), 0)
  const total = sum(all)
  const comparable = total > 0 && all.every((l) => l.ccy !== 'USD' || counted(l))
  return filled.map((g) => ({ ...g, share: comparable && (!g.lines.length || g.lines.some(counted)) ? sum(g.lines) / total : null }))
}

/** The currencies that need an euro rate to be compared: those with an open position, the euro left out. */
export function ratesNeeded(rows, quoteOf) {
  const open = rows.filter((r) => r.kind === 'open').map((r) => currencyOf(quoteOf(r.symbol)))
  return [...new Set(open)].filter((c) => c !== 'EUR' && /^[A-Z]{3}$/.test(c)).sort()
}

/** Which rows a picked group keeps in the table: its currency, and paper or real money. */
export const keepFor = (groupId, live, groups, quoteOf) => (row) => !!row.live === live && groupOf(currencyOf(quoteOf(row.symbol)), groups) === groupId

/**
 * The cards picked after a click on `id`. `picked` = the ids picked now, or null = all of them (nothing hidden).
 * From all, a click keeps only that card; after that each click adds or removes one. Every card of `all` = null again.
 */
export function pickCard(picked, id, all) {
  if (!picked) return all.length > 1 ? [id] : null
  const next = picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id]
  return all.every((a) => next.includes(a)) ? null : next
}

/**
 * What the Portfolio view shows for the picked cards (`cards` = [{ id, group, live, label }]): null = everything, else
 * { ids, label, keep(row), keepAsset(id) }. Positions and trades by currency and paper / real money; an asset of the
 * list by its currency only.
 */
export function selectionOf(ids, cards, groups, quoteOf) {
  if (!ids) return null
  const picked = cards.filter((c) => ids.includes(c.id))
  const wanted = picked.map((c) => c.group)
  return {
    ids,
    label: picked.map((c) => c.label).join(', ') || 'no currency selected',
    keep: (row) => picked.some((c) => keepFor(c.group, c.live, groups, quoteOf)(row)),
    keepAsset: (assetId) => wanted.includes(groupOf(currencyOf(quoteOf(assetId)), groups)),
  }
}
