// Several assets picked in the asset list, to give them all the same strategy.
// Pure helpers, tested in test/asset_selection.test.js.

/** The chosen ids with `id` added or taken away, in the order of the asset list. */
export function toggleId(chosen, id, order = []) {
  const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]
  return order.length ? order.filter((x) => next.includes(x)) : next
}

/** Only ids still in the list (an asset removed meanwhile drops out). */
export const keepKnown = (chosen, order) => chosen.filter((id) => order.includes(id))

/**
 * Give every chosen asset the strategy `name`, one after the other (each one re-reads its history, so they are
 * not sent all at once). `send(id, name)` posts one; a failure is noted and the others still go ahead.
 * Returns { done: [ids], failed: [{ id, message }] }.
 */
export const applyStrategy = (ids, name, send) => applyEach(ids, (id) => send(id, name))

/** `send(id)` for every id, one after the other; a failure is noted and the others still go ahead. Same answer as applyStrategy. */
export async function applyEach(ids, send) {
  const done = []
  const failed = []
  for (const id of ids) {
    try {
      await send(id)
      done.push(id)
    } catch (e) {
      failed.push({ id, message: e?.message || String(e) })
    }
  }
  return { done, failed }
}

/**
 * The toast after applying: how many changed, and which failed and why. `what` = the words after the count,
 * default "now use(s) <label>".
 */
export function applyText({ done, failed }, label, what = null) {
  const n = done.length
  const ok = n ? `${n} ${n === 1 ? 'asset' : 'assets'} ${what ?? `${n === 1 ? 'now uses' : 'now use'} ${label.toLowerCase()}`}` : ''
  const bad = failed.length ? `Not changed: ${failed.map((f) => `${f.id} (${f.message})`).join(', ')}` : ''
  return [ok, bad].filter(Boolean).join('. ')
}

/**
 * The Strategies tab while assets are selected: what they use now. `assets` = GET /api/strategies `assets`.
 * Returns { strategy: the one they all use, or null when they differ, uses: [{ name, ids }] (most used first) }.
 */
export function selectionStrategy(assets, ids) {
  const mine = assets.filter((a) => ids.includes(a.id))
  const uses = []
  for (const a of mine) {
    const row = uses.find((u) => u.name === a.strategy)
    if (row) row.ids.push(a.id)
    else uses.push({ name: a.strategy, ids: [a.id] })
  }
  uses.sort((x, y) => y.ids.length - x.ids.length)
  return { strategy: uses.length === 1 ? uses[0].name : null, uses }
}

/** The own values every one of `owns` has with the same value (what the form starts from for the selection). */
export function sharedValues(owns) {
  if (!owns.length) return {}
  const [first, ...rest] = owns
  return Object.fromEntries(Object.entries(first).filter(([k, v]) => rest.every((o) => k in o && o[k] === v)))
}

/**
 * One asset's own values after a change made for the whole selection. Only the options changed in the form
 * (`start` -> `end`, full values) are touched, so each asset keeps its other values of its own.
 * A value set back to the default (`base`) is dropped, so the asset follows the default again.
 */
export function mergedOwn(own, start, end, base) {
  const next = { ...own }
  for (const k of Object.keys(end)) {
    if (end[k] === start[k]) continue
    if (end[k] === base[k]) delete next[k]
    else next[k] = end[k]
  }
  return next
}
