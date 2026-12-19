/** Recap line of the stop-display plugin on the Plugins tab, from the status (`stopDisplay`). Null while the plugin is off. */
export function recap({ status }) {
  const s = status?.stopDisplay
  if (!s) return null
  const where = [s.chart && 'chart', s.table && 'positions table', s.telegram && 'Telegram /info'].filter(Boolean)
  return where.length ? `Current stop shown on: ${where.join(', ')}` : 'Shown nowhere (all three switched off)'
}
