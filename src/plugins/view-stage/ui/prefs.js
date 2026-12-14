/** The Stage's choices in this browser (pure helpers, tested in ../test). */
export const ANIMATION_KEY = 'bot-stage-animation'
export const CHART_KEY = 'bot-stage-chart'

/** What happens on screen when a signal changes what a position does. */
export const ANIMATIONS = [
  { id: 'funny', label: 'Funny', hint: 'A magic trick: a spell turns the asset into a position, shields go up for a trailing stop, a puff of smoke when a signal sells.' },
  { id: 'palese', label: 'Clear', hint: 'A big banner in the middle of the chart that says what changed, for a few seconds.' },
  { id: 'simple', label: 'Simple', hint: 'A small note in the corner of the chart that fades away.' },
  { id: 'off', label: 'Off', hint: 'Nothing moves: the asset leaves the favorites and its position shows in the chart.' },
]
export const DEFAULT_ANIMATION = 'simple'

/** A saved choice, or the default when nothing (or something unknown) is saved. */
export const normalizeAnimation = (v) => (ANIMATIONS.some((a) => a.id === v) ? v : DEFAULT_ANIMATION)

/** The Plugins-tab recap line. */
export const animationRecap = (v) => `Animations: ${ANIMATIONS.find((a) => a.id === normalizeAnimation(v)).label.toLowerCase()} (this browser)`
