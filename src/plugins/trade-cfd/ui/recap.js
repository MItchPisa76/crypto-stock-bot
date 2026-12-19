/** Recap line of the trade-cfd plugin on the Plugins tab, from GET /api/settings (`cfd`). Null while the plugin is off. */
const DIRECTION_NAMES = { long: 'long only', short: 'short only', both: 'long and short' }

export function recap({ settings }) {
  const s = settings?.cfd
  if (!s) return null
  const own = Object.keys(s.assets || {}).length
  return `Paper: ${DIRECTION_NAMES[s.direction] || s.direction}${own ? `, ${own} asset${own === 1 ? '' : 's'} with their own choice` : ''}; real money stays long`
}
