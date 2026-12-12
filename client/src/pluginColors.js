/**
 * Plugin colors: a plugin's ui/index.jsx may list the theme colors it draws with,
 *   colors: [{ var: '--gain', label: 'Price going up' }, ...]
 * and you can change them in its Settings dialog on the Plugins tab (components/plugins/PluginColors.jsx).
 * A changed color replaces that theme variable inside the plugin's own parts only (colorStyle on their root
 * element), so the rest of the dashboard keeps its colors. Kept in this browser: localStorage `bot-colors` =
 * { <plugin>: { <var>: '#rrggbb' } }. Pure functions (no React) so the tests can import them.
 */
export const COLORS_KEY = 'bot-colors'

const isVar = (v) => typeof v === 'string' && /^--[a-z0-9-]+$/.test(v)
const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

/** The saved text -> { plugin: { var: '#rrggbb' } }; anything else is dropped. */
export function normalizeColors(raw) {
  let o = null
  try { o = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw } catch { return {} }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {}
  const out = {}
  for (const [plugin, vars] of Object.entries(o)) {
    if (!vars || typeof vars !== 'object' || Array.isArray(vars)) continue
    const kept = Object.fromEntries(Object.entries(vars).filter(([k, v]) => isVar(k) && isHex(v)).map(([k, v]) => [k, v.toLowerCase()]))
    if (Object.keys(kept).length) out[plugin] = kept
  }
  return out
}

/** A plugin's color list, checked: [{ var, label }] with a valid variable name each. */
export const colorList = (ui) => (Array.isArray(ui?.colors) ? ui.colors.filter((c) => isVar(c?.var) && c.label) : [])

/** The style for a plugin's root element: { '--gain': '#...' } for its listed colors that were changed. */
export function colorStyle(saved, plugin, colors) {
  const mine = saved[plugin] || {}
  return Object.fromEntries(colors.filter((c) => mine[c.var]).map((c) => [c.var, mine[c.var]]))
}

/** Saved colors with one changed (hex) or put back to the theme (null). */
export function setColor(saved, plugin, v, hex) {
  const mine = { ...(saved[plugin] || {}) }
  if (hex && isHex(hex)) mine[v] = hex.toLowerCase()
  else delete mine[v]
  const out = { ...saved, [plugin]: mine }
  if (!Object.keys(mine).length) delete out[plugin]
  return out
}

/** A CSS color as #rrggbb (for the color picker): '#abc', '#aabbcc' or 'rgb(1, 2, 3)'; else null. */
export function toHex(css) {
  const s = String(css || '').trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(s)) return s
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${[...s.slice(1)].map((c) => c + c).join('')}`
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(s)
  return m ? `#${m.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}` : null
}
