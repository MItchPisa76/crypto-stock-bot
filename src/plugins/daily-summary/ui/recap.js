/** Recap line of the daily-summary plugin on the Plugins tab, from the live status (`daily`). Null while it is off. */
export function recap({ status }) {
  const d = status?.daily
  if (!d) return null
  const ch = d.channels || {}
  const where = [ch.email?.daily && ch.email.configured && ch.email.on && 'by email', ch.telegram?.daily && ch.telegram.configured && ch.telegram.on && 'in Telegram'].filter(Boolean)
  if (!where.length) return `At ${d.time}, but no channel sends it`
  return `At ${d.time} (${d.tz}) ${where.join(' and ')}`
}
