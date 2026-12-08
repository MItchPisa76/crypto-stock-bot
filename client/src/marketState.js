// The selected asset's market and connection state, from the live status (status.connections, built by
// src/connections.js). No React here, so the tests can import it.

/**
 * One asset's state: { state, nextOpen, error, server } or null when unknown.
 *   state   'ok' | 'closed' (market closed) | 'slow' (no answer lately) | 'down' (connection problem) | 'demo' | 'stopped' | 'off'
 *   error   the plain-language reason when there is a problem, else null
 *   server  the name of the server (e.g. "Alpaca")
 */
export function assetHealth(connections, id) {
  for (const s of connections?.services || []) {
    if (s.group !== 'market') continue
    const a = (s.assets || []).find((x) => x.id === id)
    if (!a) continue
    const problem = a.state === 'down' || a.state === 'slow'
    return {
      state: a.state,
      nextOpen: a.state === 'closed' ? a.nextOpen ?? s.nextOpen ?? null : null,
      error: problem ? s.error || a.error || null : null,
      server: s.name,
    }
  }
  return null
}

/** The connection problem in one sentence, or null when there is none. */
export function connectionProblem(h) {
  if (!h) return null
  if (h.state === 'down') return `Connection problem with ${h.server}${h.error ? `: ${h.error}` : ''}. The price is not updating.`
  if (h.state === 'slow') return `No answer from ${h.server} lately. The price may be out of date.`
  return null
}
