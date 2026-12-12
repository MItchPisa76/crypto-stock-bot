/**
 * Dashboard parts of the chart-candles plugin, found by client/src/pluginUi.js: the Candles chart in the picker
 * above the chart. Its on/off buttons (prefs.js) sit in the chart's header row (the Legend) and are kept in this browser.
 */
import { useEffect, useState } from 'react'
import { CandleChart } from './CandleChart.jsx'
import { PREFS_KEY, TOOLS, normalizePrefs } from './prefs.js'
import './candles.css'

const read = () => { try { return normalizePrefs(localStorage.getItem(PREFS_KEY)) } catch { return normalizePrefs(null) } }

/**
 * The tools that are on. The buttons (header row) and the chart are two components, so a change is saved in this
 * browser and announced with a window event; every user of this hook reads it again.
 */
function useTools() {
  const [tools, setTools] = useState(read)
  useEffect(() => {
    const again = () => setTools(read())
    window.addEventListener(PREFS_KEY, again)
    window.addEventListener('storage', again) // another tab changed it
    return () => { window.removeEventListener(PREFS_KEY, again); window.removeEventListener('storage', again) }
  }, [])
  const toggle = (id) => {
    const next = { ...read(), [id]: !read()[id] }
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)) } catch { /* private mode: this page only */ }
    setTools(next)
    window.dispatchEvent(new Event(PREFS_KEY))
  }
  return [tools, toggle]
}

function Candles({ status, symbol, position, markers }) {
  const [tools] = useTools()
  return <CandleChart data={status.priceHistory} position={position} markers={markers} symbolKey={symbol} tools={tools} stopLine={!!status.stopDisplay?.chart} />
}

/** The tools' on/off buttons, in the chart's header row. */
function ToolButtons() {
  const [tools, toggle] = useTools()
  return (
    <div className="candles__tools" role="group" aria-label="Chart tools">
      {TOOLS.map((t) => (
        <button key={t.id} type="button" className={`candles__tool candles__tool--${t.id}`} aria-pressed={tools[t.id]} title={t.title} onClick={() => toggle(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

export default { charts: { candles: { Component: Candles, Legend: ToolButtons } } }
