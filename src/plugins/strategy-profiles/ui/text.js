/** Words of the strategy-profiles plugin for the dashboard. Pure, so the tests can run them without a browser. */

/** The plugin's status field, or null while the plugin is off. */
export const profilesOf = (status) => status?.strategyProfiles ?? null;

/** Recap line on the Plugins tab. */
export function recap({ status }) {
  const p = profilesOf(status)
  if (!p) return null
  const n = p.names?.length || 0
  return `In use: ${p.active}${n > 1 ? ` (${n} profiles)` : ''}`
}

/** A strategy's label from the status (an asset that follows it), else its id. */
export function strategyLabel(id, status) {
  return (status?.symbols || []).find((s) => s.strategy?.name === id)?.strategy?.label || id
}

/** One profile's contents in words, from its summary (profiles.js summaryOf). */
export function summaryText(summary, status) {
  if (!summary) return ''
  const parts = []
  if (summary.assets) {
    const names = summary.strategies.map((s) => strategyLabel(s, status)).join(', ')
    parts.push(`${summary.assets} ${summary.assets === 1 ? 'asset' : 'assets'} with a chosen strategy (${names})`)
  }
  if (summary.defaults) parts.push(`changed defaults for ${summary.defaults} ${summary.defaults === 1 ? 'strategy' : 'strategies'}`)
  if (summary.ownValues) parts.push(`own values on ${summary.ownValues} ${summary.ownValues === 1 ? 'asset' : 'assets'}`)
  return parts.length ? parts.join(', ') : 'Every asset on its configured strategy, with the defaults'
}

/** The question before a switch. */
export function switchQuestion(name) {
  return `From now on every asset follows the strategies, signals and options of "${name}". ` +
    'The account, its open positions and the connections stay the same; open positions are closed by the new rules and their own stops. ' +
    'The profile in use now keeps its current setup.'
}
