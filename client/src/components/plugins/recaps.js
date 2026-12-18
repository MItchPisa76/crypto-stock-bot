/**
 * One-line recap of each plugin's settings, shown in its row on the Plugins tab.
 * `status` is the live status (email, telegram, daily, paperReset), `settings` the answer of GET /api/settings
 * (marketClose). Returns null when there is nothing to say (the plugin is off or has no settings).
 */
import { localTime } from '../../format.js'

const EVENT_NAMES = { trade: 'buys and sells', approval: 'orders waiting for you', signal: 'signals' }
const MOVE_NAMES = { gainLoss: 'losing or winning', recover: 'losing, then back', account: 'whole account today' }
const pctText = (v) => `${Number((v * 100).toFixed(3))}%`
const events = (list) => (list?.length ? list.map((e) => EVENT_NAMES[e] || e).join(', ') : 'nothing chosen')

function marketClose({ settings }) {
  const s = settings?.marketClose
  if (!s) return null
  return s.on ? `Sells ${s.minutes} minutes before the market closes` : 'Off: positions are kept over the close'
}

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

function paperReset({ status }) {
  const r = status?.paperReset
  if (!r) return null
  return r.statsSince ? `Statistics counted since ${localTime(r.statsSince)}` : 'Statistics counted from the start'
}

function stopDisplay({ status }) {
  const s = status?.stopDisplay
  if (!s) return null
  const where = [s.chart && 'chart', s.table && 'positions table', s.telegram && 'Telegram /info'].filter(Boolean)
  return where.length ? `Current stop shown on: ${where.join(', ')}` : 'Shown nowhere (all three switched off)'
}

const DIRECTION_NAMES = { long: 'long only', short: 'short only', both: 'long and short' }

function cfd({ settings }) {
  const s = settings?.cfd
  if (!s) return null
  const own = Object.keys(s.assets || {}).length
  return `Paper: ${DIRECTION_NAMES[s.direction] || s.direction}${own ? `, ${own} asset${own === 1 ? '' : 's'} with their own choice` : ''}; real money stays long`
}

const RECAPS = {
  'market-close': marketClose,
  'notify-email': email,
  'notify-telegram': telegram,
  'daily-summary': daily,
  'paper-reset': paperReset,
  'stop-display': stopDisplay,
  'trade-cfd': cfd,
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
