// Which tools of the candle chart are on, kept in this browser (localStorage bot-chart-candles).

export const PREFS_KEY = 'bot-chart-candles'

/** The tools in the order of their buttons. `on` = the default. */
export const TOOLS = [
  { id: 'candles', label: 'Candles', title: 'Red and green candles (off: a line through the closes)', on: true },
  { id: 'bollinger', label: 'Bollinger', title: 'Bollinger bands: 20-candle average, 2 standard deviations above and below', on: true },
  { id: 'channel', label: 'Trend channel', title: 'A straight line fitted through the last 50 closes, with a band around it, and the trend per candle', on: false },
  { id: 'ema', label: 'EMA 20 / 50', title: 'Exponential moving averages of 20 and 50 candles', on: false },
  { id: 'macd', label: 'MACD', title: 'MACD (12, 26, 9) in the strip under the chart (off: RSI)', on: true },
  { id: 'volume', label: 'Volume', title: 'Volume per candle at the bottom (only where the platform sends it)', on: false },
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

/**
 * Auto zoom of the price scale, kept in the same saved text as the tools (key `autoZoom`), on unless switched off:
 * the scale fits the candles, so small moves of a high price are visible (zoom.js).
 */
export const AUTO_ZOOM = { id: 'autoZoom', label: 'Auto zoom', title: 'Fit the price scale to the candles, so small moves show (the stop, target and bands may then sit past the edge, marked with an arrow). Off: the scale fits everything drawn.' }

export function autoZoomOf(raw) {
  let saved = {}
  try { saved = typeof raw === 'string' ? JSON.parse(raw) || {} : raw || {} } catch { saved = {} }
  return typeof saved.autoZoom === 'boolean' ? saved.autoZoom : true
}

/**
 * The tools that are on, in words, for the Plugins tab: "Draws Candles, Bollinger, MACD" or "Draws a line only".
 * With `autoZoom` given (true / false) it also says how the price scale is fitted.
 */
export function toolsRecap(prefs, autoZoom) {
  const on = TOOLS.filter((t) => prefs[t.id]).map((t) => t.label)
  const scale = autoZoom === undefined ? '' : autoZoom ? '; auto zoom' : '; scale fits everything'
  return on.length ? `Draws ${on.join(', ')}${scale} (this browser)` : `Draws a line through the closes only${scale} (this browser)`
}
