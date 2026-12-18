/**
 * The display plugin's part in place 'app' (core App.jsx, mounted once): applies the choices to the whole page.
 * Text size = CSS zoom on #root (the dashboard's sizes are in px); compact rows = class `display--compact` on
 * <html> (display.css); number format and clock = core format.js setDisplayFormat. `onApplied()` makes the core
 * draw the page again. Switched off (or removed), everything goes back to the dashboard's own way.
 */
import { useEffect } from 'react'
import { setDisplayFormat } from '../../../../client/src/format.js'
import { useSharedLocal } from '../../../../client/src/hooks.js'
import { DEFAULT_PREFS, PREFS_KEY, formatOf, normalizePrefs } from './prefs.js'
import './display.css'

function apply(prefs) {
  const root = document.getElementById('root')
  if (root) root.style.zoom = prefs.textSize === 100 ? '' : String(prefs.textSize / 100)
  document.documentElement.classList.toggle('display--compact', prefs.compact)
  setDisplayFormat(formatOf(prefs))
}

export default function ApplyDisplay({ onApplied }) {
  const [raw] = useSharedLocal(PREFS_KEY, '{}')
  useEffect(() => {
    apply(normalizePrefs(raw))
    onApplied?.()
  }, [raw, onApplied])
  useEffect(() => () => apply(DEFAULT_PREFS), []) // unmounted: the dashboard's own look again
  return null
}
