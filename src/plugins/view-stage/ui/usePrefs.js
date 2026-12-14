/** The Stage's browser choices, shared at once between the Stage and its Settings dialog (useSharedLocal). */
import { useSharedLocal } from '../../../../client/src/hooks.js'
import { ANIMATION_KEY, CHART_KEY, DEFAULT_ANIMATION, normalizeAnimation } from './prefs.js'

export function useAnimation() {
  const [raw, set] = useSharedLocal(ANIMATION_KEY, DEFAULT_ANIMATION)
  return [normalizeAnimation(raw), set]
}

/** The chart chosen for one center mode ('all' = the open positions, 'asset' = one asset). */
export function useStageChart(mode) {
  return useSharedLocal(`${CHART_KEY}:${mode}`, '')
}
