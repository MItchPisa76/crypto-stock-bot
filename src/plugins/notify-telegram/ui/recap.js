import { eventsText } from '../../../../client/src/components/plugins/alertText.js'

const MOVE_NAMES = { gainLoss: 'losing or winning', recover: 'losing, then back', account: 'whole account today' }
const pctText = (v) => `${Number((v * 100).toFixed(3))}%`

/** Recap line of the notify-telegram plugin on the Plugins tab, from the live status (`telegram`). Null while it is off. */
export function recap({ status }) {
  const t = status?.telegram
  if (!t) return null
  if (!t.hasToken) return 'Not set up yet (no bot token)'
  if (!t.configured) return 'Not connected to a chat yet'
  if (!t.on) return 'Off'
  const m = t.moves
  const moves = m?.on ? `profit alerts: ${MOVE_NAMES[m.mode] || m.mode} (−${pctText(m.lossPct)}${m.mode === 'recover' ? '' : ` / +${pctText(m.gainPct)}`})` : 'profit alerts off'
  return `On: ${eventsText(t.events)}; ${moves}`
}
