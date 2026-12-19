/**
 * One-line recap of each plugin's settings, shown in its row on the Plugins tab: here the alert plugins' lines,
 * the others come from their own ui/index.jsx `recap`. `status` is the live status (email, telegram, daily),
 * `settings` the answer of GET /api/settings. Returns null when there is nothing to say (the plugin is off).
 */
const EVENT_NAMES = { trade: 'buys and sells', approval: 'orders waiting for you', signal: 'signals' }
const MOVE_NAMES = { gainLoss: 'losing or winning', recover: 'losing, then back', account: 'whole account today' }
const pctText = (v) => `${Number((v * 100).toFixed(3))}%`
const events = (list) => (list?.length ? list.map((e) => EVENT_NAMES[e] || e).join(', ') : 'nothing chosen')

function email({ status }) {
  const e = status?.email
  if (!e) return null
  if (!e.configured) return 'Not set up yet (SMTP settings in .env)'
  return e.on ? `On, to ${e.to}: ${events(e.events)}` : 'Off'
}

function telegram({ status }) {
  const t = status?.telegram
  if (!t) return null
  if (!t.hasToken) return 'Not set up yet (no bot token)'
  if (!t.configured) return 'Not connected to a chat yet'
  if (!t.on) return 'Off'
  const m = t.moves
  const moves = m?.on ? `profit alerts: ${MOVE_NAMES[m.mode] || m.mode} (−${pctText(m.lossPct)}${m.mode === 'recover' ? '' : ` / +${pctText(m.gainPct)}`})` : 'profit alerts off'
  return `On: ${events(t.events)}; ${moves}`
}

function daily({ status }) {
  const d = status?.daily
  if (!d) return null
  const ch = d.channels || {}
  const where = [ch.email?.daily && ch.email.configured && ch.email.on && 'by email', ch.telegram?.daily && ch.telegram.configured && ch.telegram.on && 'in Telegram'].filter(Boolean)
  if (!where.length) return `At ${d.time}, but no channel sends it`
  return `At ${d.time} (${d.tz}) ${where.join(' and ')}`
}

const RECAPS = {
  'notify-email': email,
  'notify-telegram': telegram,
  'daily-summary': daily,
}

/**
 * The recap line of plugin `name`, or null. `ui` = the plugins' own dashboard code (client/src/pluginUi.js
 * PLUGIN_UI): a plugin whose ui/index.jsx exports `recap(data)` writes its own line (chart plugins).
 */
export function pluginRecap(name, data, ui = {}) {
  const fn = RECAPS[name] || ui[name]?.recap
  return fn ? fn(data) : null
}

/** True when the dashboard has a settings dialog for this plugin: a form here, the plugin's own `settings`, or its `colors`. */
export const hasSettings = (name, ui = {}) => name in RECAPS || typeof ui[name]?.settings === 'function' || (Array.isArray(ui[name]?.colors) && ui[name].colors.length > 0)
