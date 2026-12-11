import { api } from './api.js'

/** Filters and sorting for the add dialog's market list (the same rules as src/markets/index.js). */
export function filterRows(rows, { q = '', quote = '', spotOnly = true } = {}) {
  const t = String(q).trim().toUpperCase()
  return rows.filter((r) =>
    (!spotOnly || (r.active && r.type !== 'leveraged'))
    && (!quote || r.quote === quote)
    && (!t || r.symbol.toUpperCase().includes(t) || (r.base || '').includes(t) || (r.name || '').toUpperCase().includes(t)))
}

export function sortRows(rows, by = 'volume') {
  const az = (a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0)
  return [...rows].sort(by === 'az' ? az : (a, b) => ((b.volumeUsd ?? -1) - (a.volumeUsd ?? -1)) || az(a, b))
}

export function quotesOf(rows) {
  const n = new Map()
  for (const r of rows) if (r.quote) n.set(r.quote, (n.get(r.quote) || 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1]).map(([quote, count]) => ({ quote, count }))
}

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
export const volumeText = (v, quote) => (v === null || v === undefined ? '' : `${compact.format(v)} ${quote}`)

// lists already downloaded in this browser tab (the server keeps them ~1 hour too)
const lists = new Map()
const CLIENT_TTL = 10 * 60_000
export async function loadMarketList(venue, { refresh = false } = {}) {
  const hit = lists.get(venue)
  if (hit && !refresh && Date.now() - hit.at < CLIENT_TTL) return hit.data
  const data = await api.get(`/api/markets/${encodeURIComponent(venue)}${refresh ? '?refresh=1' : ''}`)
  // an old saved list with nothing in it is no list: show why the download failed (with Try again)
  if (data?.stale && !data.assets?.length) throw new Error(data.message || 'The list could not be downloaded.')
  lists.set(venue, { at: Date.now(), data })
  return data
}
