import { useSharedLocal } from './hooks.js'
import { COLORS_KEY, colorList, colorStyle, normalizeColors } from './pluginColors.js'

/**
 * The style a plugin puts on the root element of its dashboard parts, so its changed colors show there:
 *   <div style={usePluginColors('view-orbit', COLORS)}>   (COLORS = the list its ui/index.jsx exports as `colors`)
 * Follows the Settings dialog at once (useSharedLocal).
 */
export function usePluginColors(plugin, colors) {
  const [raw] = useSharedLocal(COLORS_KEY, '{}')
  return colorStyle(normalizeColors(raw), plugin, colorList({ colors }))
}
