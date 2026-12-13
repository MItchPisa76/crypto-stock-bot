/**
 * Dashboard part of the backtest-history plugin, found by client/src/pluginUi.js: the saved comparisons, shown under
 * the comparison on the Backtest tab (place 'backtest-history' in BacktestPanel.jsx).
 */
import HistoryPanel from './HistoryPanel.jsx'

export default {
  panels: { 'backtest-history': HistoryPanel },
}
