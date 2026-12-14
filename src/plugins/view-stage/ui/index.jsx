/**
 * Dashboard parts of the view-stage plugin, found by client/src/pluginUi.js: the Stage board view (place
 * 'board-view', a button under Portfolio in the assets list), its Settings dialog and recap on the Plugins tab.
 */
import Stage from './Stage.jsx'
import StageSettings from './StageSettings.jsx'
import { ANIMATION_KEY, animationRecap } from './prefs.js'
import { COLORS } from './colors.js'

const recap = () => {
  let raw = null
  try { raw = localStorage.getItem(ANIMATION_KEY) } catch { /* none */ }
  return animationRecap(raw)
}

export default { colors: COLORS, panels: { 'board-view': Stage }, settings: StageSettings, recap }
