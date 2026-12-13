import { useSharedLocal } from '../../hooks.js'
import { COLORS_KEY, normalizeColors, setColor, toHex } from '../../pluginColors.js'

/** The theme's current value of a variable as #rrggbb (light, warm or dark theme). */
const themeColor = (v) => toHex(getComputedStyle(document.documentElement).getPropertyValue(v)) || '#808080'

/**
 * The Colors part of a plugin's Settings dialog: one color picker per color the plugin lists (pluginColors.js),
 * "Theme" puts one back, "Reset colors" all of them. Kept in this browser; the plugin's charts change at once.
 */
export default function PluginColors({ plugin, colors }) {
  const [raw, setRaw] = useSharedLocal(COLORS_KEY, '{}')
  const saved = normalizeColors(raw)
  const mine = saved[plugin] || {}
  const save = (v, hex) => setRaw(JSON.stringify(setColor(saved, plugin, v, hex)))
  return (
    <fieldset className="colors">
      <legend>Colors</legend>
      <p className="group__hint">Change how this plugin draws; the rest of the dashboard keeps its colors. Kept in this browser.</p>
      <ul className="colors__list">
        {colors.map((c) => (
          <li key={c.var} className="colors__row">
            <input type="color" aria-label={c.label} value={mine[c.var] || themeColor(c.var)} onChange={(e) => save(c.var, e.target.value)} />
            <span>{c.label}</span>
            {mine[c.var] && <button type="button" className="linklike" onClick={() => save(c.var, null)}>Theme</button>}
          </li>
        ))}
      </ul>
      {Object.keys(mine).length > 0 && (
        <button type="button" className="btn btn--small" onClick={() => setRaw(JSON.stringify(Object.fromEntries(Object.entries(saved).filter(([k]) => k !== plugin))))}>Reset colors</button>
      )}
    </fieldset>
  )
}
