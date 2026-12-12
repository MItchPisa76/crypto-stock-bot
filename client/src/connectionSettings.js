/**
 * Which Configuration service (keys, test, paper / real switch) belongs to which row of the Connections tab.
 * Pure, so it is easy to test (test/connection_settings.test.js).
 *
 * Rows: market:<venue> and live:<venue> -> the service of that platform (crypto:binance, alpaca, etoro...);
 * alerts:email / alerts:telegram -> the email / telegram service.
 */

// services that are not a connection: they stay in the Configuration section of the Settings tab
export const NOT_CONNECTIONS = ['dashboard']

/** The service for one connection row (its id), or null. */
export function serviceForConnection(connId, services = []) {
  const [kind, name] = String(connId).split(':')
  if (!name) return null
  if (kind === 'alerts') return services.find((s) => s.id === name) || null
  return services.find((s) => (s.platform?.venue || s.platform) === name) || services.find((s) => s.id === name || s.id === `crypto:${name}`) || null
}

/** Services that are connections but have no row yet (nothing uses them now), in catalog order. */
export function servicesWithoutRow(services = [], rows = []) {
  const used = new Set(rows.map((r) => serviceForConnection(r.id, services)?.id).filter(Boolean))
  return services.filter((s) => !used.has(s.id) && !NOT_CONNECTIONS.includes(s.id))
}

/** One line about a service's keys: "Keys set", "2 of 4 set", "Not set up". Required fields count first. */
export function keysRecap(s) {
  const fields = s?.fields || []
  if (!fields.length) return null
  const set = fields.filter((f) => f.set).length
  const required = fields.filter((f) => f.required)
  if (required.length && required.some((f) => !f.set)) return set ? `${set} of ${fields.length} set, required ones missing` : 'Not set up'
  if (!set) return 'Not set up'
  return set === fields.length ? 'Keys set' : `${set} of ${fields.length} set`
}
