// Which chart tool is shown under the asset (kept in this browser). Shared by the chart switch above the chart and
// the chart plugins' Settings dialogs on the Plugins tab, so both always agree.
import { useSharedLocal } from './hooks.js'

export const CHART_KEY = 'bot-chart-tool'

/** [chosen chart id ('' = the first one), choose(id)]. */
export const useChartChoice = () => useSharedLocal(CHART_KEY, '')
