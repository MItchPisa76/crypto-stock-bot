/** Recap line of the market-close plugin on the Plugins tab, from GET /api/settings (`marketClose`). Null until loaded. */
export function recap({ settings }) {
  const s = settings?.marketClose
  if (!s) return null
  return s.on ? `Sells ${s.minutes} minutes before the market closes` : 'Off: positions are kept over the close'
}
