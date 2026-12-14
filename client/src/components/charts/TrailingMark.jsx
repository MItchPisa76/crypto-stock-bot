/**
 * The mark of the moment a position's trailing stop started, for the price charts (chart-line, chart-candles):
 * a dashed vertical line over the plot, a diamond on the price and a short label at the top.
 * x / y = the point in chart pixels, top / bottom = the plot's edges, title = the hover text.
 */
export default function TrailingMark({ x, y, top, bottom, title }) {
  const color = 'var(--warn, #b7791f)'
  return (
    <g className="trailmark" pointerEvents="visiblePainted">
      <title>{title}</title>
      <line x1={x} x2={x} y1={top} y2={bottom} style={{ stroke: color }} strokeWidth="1.2" strokeDasharray="4 3" opacity="0.8" />
      <path d={`M${x} ${y - 6} l6 6 l-6 6 l-6 -6 z`} style={{ fill: color, stroke: 'var(--panel)' }} strokeWidth="1.5" />
      <text x={x + 5} y={top + 11} style={{ fill: color, fontWeight: 600, fontSize: 11, stroke: 'var(--panel)', strokeWidth: 4, paintOrder: 'stroke' }}>Trailing on</text>
    </g>
  )
}
