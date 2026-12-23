// Pure helpers for public access (paper only): what a public bot's dashboard keeps in the browser, and the
// requests that load it into the next public bot (GuestStart.jsx). A public bot keeps nothing on the server.

/** localStorage: the visitor's setup, and the bot (its start time) that already got it. */
export const SETUP_KEY = 'bot-guest-setup'
export const READY_KEY = 'bot-guest-ready'

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const hasKeys = (v) => isObject(v) && Object.keys(v).length > 0

/** True inside a public bot (its status says account.guest). */
export function isGuest(status) {
  return status?.account?.guest === true
}

/**
 * The setup to keep, from the status, GET /api/settings and GET /api/strategies:
 * { assets: [{ id, timeframe, strategy }], settings: { behavior, leverage, paperBuyAmount, risk, refreshSeconds },
 *   defaults: { strategy: values }, own: [{ id, strategy, values }] }. Positions and trades are not kept.
 */
export function snapshotOf({ status, settings = {}, strategies = {} }) {
  const assets = (status?.symbols || []).map((s) => ({
    id: s.symbol,
    timeframe: settings.timeframes?.[s.symbol] ?? null, // null = the configured candle size
    strategy: settings.strategies?.[s.symbol] ?? null, // null = the configured strategy
  }))
  const defaults = {}
  for (const st of strategies.strategies || []) if (hasKeys(st.savedDefaults)) defaults[st.name] = st.savedDefaults
  const own = (strategies.assets || []).filter((a) => hasKeys(a.own)).map((a) => ({ id: a.id, strategy: a.strategy, values: a.own }))
  const kept = {}
  for (const key of ['behavior', 'leverage', 'paperBuyAmount', 'refreshSeconds']) if (settings[key] !== undefined) kept[key] = settings[key]
  if (hasKeys(settings.riskOverrides)) kept.risk = settings.riskOverrides
  return { assets, settings: kept, defaults, own }
}

/** The saved setup from its text, or null when there is none or it is not one. */
export function parseSetup(text) {
  try {
    const setup = JSON.parse(text)
    if (!isObject(setup) || !Array.isArray(setup.assets)) return null
    return {
      assets: setup.assets.filter((a) => isObject(a) && typeof a.id === 'string' && a.id),
      settings: isObject(setup.settings) ? setup.settings : {},
      defaults: isObject(setup.defaults) ? setup.defaults : {},
      own: Array.isArray(setup.own) ? setup.own.filter((o) => isObject(o) && typeof o.id === 'string' && typeof o.strategy === 'string' && isObject(o.values)) : [],
    }
  } catch {
    return null
  }
}

/**
 * The requests that turn a fresh public bot (asset ids `current`) into the saved setup, in order: the asset
 * list first (assets not in the setup taken off, missing ones added), then each asset's candle size and
 * strategy, the strategies' values, the settings. Each is [path, body] for api.post.
 */
export function restoreSteps(setup, current = []) {
  const wanted = setup.assets.map((a) => a.id)
  const steps = []
  for (const id of current) if (!wanted.includes(id)) steps.push(['/api/assets/remove', { id }])
  for (const id of wanted) if (!current.includes(id)) steps.push(['/api/assets', { spec: id }])
  for (const a of setup.assets) {
    if (a.timeframe) steps.push(['/api/assets/timeframe', { id: a.id, timeframe: a.timeframe }])
    if (a.strategy) steps.push(['/api/assets/strategy', { id: a.id, name: a.strategy }])
  }
  for (const [strategy, values] of Object.entries(setup.defaults)) if (hasKeys(values)) steps.push(['/api/strategies/options', { strategy, values }])
  for (const o of setup.own) steps.push(['/api/strategies/options', { strategy: o.strategy, id: o.id, values: o.values }])
  if (hasKeys(setup.settings)) steps.push(['/api/settings', setup.settings])
  return steps
}

/** One line on what was loaded: '3 assets and their strategies loaded from this browser.' (problems counted). */
export function restoreText(setup, failed) {
  const n = setup.assets.length
  const what = `${n} ${n === 1 ? 'asset' : 'assets'} and ${n === 1 ? 'its' : 'their'} strategies loaded from this browser`
  return failed ? `${what}; ${failed} ${failed === 1 ? 'part' : 'parts'} could not be loaded.` : `${what}.`
}
