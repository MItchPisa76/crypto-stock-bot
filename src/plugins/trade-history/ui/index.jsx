/**
 * Dashboard part of the trade-history plugin, found by client/src/pluginUi.js: the chart of one closed trade,
 * shown in the Portfolio view (place 'portfolio-trade' in App.jsx) when you click a closed row.
 */
import TradeChart from './TradeChart.jsx'
import { COLORS } from './colors.js'

export default { colors: COLORS,
  panels: { 'portfolio-trade': TradeChart },
}
