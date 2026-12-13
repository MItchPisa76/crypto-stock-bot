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
export async function applyStrategy(ids, name, send) {
  const done = []
  const failed = []
  for (const id of ids) {
    try {
      await send(id, name)
      done.push(id)
    } catch (e) {
      failed.push({ id, message: e?.message || String(e) })
    }
  }
  return { done, failed }
}

/** The toast after applying: how many changed, and which failed and why. */
export function applyText({ done, failed }, label) {
  const n = done.length
  const ok = n ? `${n} ${n === 1 ? 'asset now uses' : 'assets now use'} ${label.toLowerCase()}` : ''
  const bad = failed.length ? `Not changed: ${failed.map((f) => `${f.id} (${f.message})`).join(', ')}` : ''
  return [ok, bad].filter(Boolean).join('. ')
}
