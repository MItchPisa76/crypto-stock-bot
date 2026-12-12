/**
 * Dashboard parts of the chart-line plugin, found by client/src/pluginUi.js.
 * A chart tool has a Component (the chart) and may have a Legend (shown in the chart's header row);
 * both get the dashboard's chart props (see pluginUi.js).
 */
import { PriceChart } from './PriceChart.jsx'

function LineChart({ status, symbol, position, markers, fastLabel, slowLabel }) {
  return (
    <PriceChart
      data={status.priceHistory} position={position} markers={markers} symbolKey={symbol}
      fastLabel={fastLabel} slowLabel={slowLabel} stopLine={!!status.stopDisplay?.chart}
    />
  )
}

function LineLegend({ fastLabel, slowLabel }) {
  return (
    <div className="legend" aria-hidden="true">
      <span><i style={{ background: 'var(--price)' }} />Price</span>
      <span><i style={{ background: 'var(--fast)' }} />{fastLabel}</span>
      <span><i style={{ background: 'var(--slow)' }} />{slowLabel}</span>
    </div>
  )
}

export default { charts: { line: { Component: LineChart, Legend: LineLegend } } }
