// Which tools of the line chart are on, kept in this browser (localStorage bot-chart-line).

export const PREFS_KEY = 'bot-chart-line'

/** The tools in the order of their switches. `on` = the default (all on: the chart as it always was). */
export const TOOLS = [
  { id: 'lines', label: 'Strategy lines', title: "The strategy's two lines (for the crossover: its fast and slow averages)", on: true },
  { id: 'rsi', label: 'RSI', title: 'The RSI strip under the chart (70 = overbought, 30 = oversold)', on: true },
  { id: 'markers', label: 'Buys and sells', title: 'A triangle where the bot or you bought and sold', on: true },
  { id: 'trailing', label: 'Trailing stop', title: "A mark where the open position's trailing stop started (TRAILING_STOP_PCT, or a signal such as Profit covers the fees)", on: true },
]

/** Saved text -> { [tool id]: true | false }; anything unknown or broken falls back to the defaults. */
export function normalizePrefs(raw) {
  let saved = {}
  try { saved = typeof raw === 'string' ? JSON.parse(raw) || {} : raw || {} } catch { saved = {} }
  const out = {}
  for (const t of TOOLS) out[t.id] = typeof saved[t.id] === 'boolean' ? saved[t.id] : t.on
  return out
}

/** The tools that are on, in words, for the Plugins tab. */
export function toolsRecap(prefs) {
  const on = TOOLS.filter((t) => prefs[t.id]).map((t) => t.label)
  return on.length ? `Price with ${on.join(', ')} (this browser)` : 'Price only (this browser)'
}
