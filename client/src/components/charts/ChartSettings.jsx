/**
 * The settings form of a chart plugin (its Settings dialog on the Plugins tab): show this chart under the asset,
 * and switch each of its tools on or off. The choices are kept in this browser and the chart follows at once.
 * tools = [{ id, label, title }], values = { [id]: bool }, onToggle(id); isDefault = shown when nothing is chosen;
 * children = the plugin's own extra sections, after the tools.
 */
import { useChartChoice } from '../../chartChoice.js'

export default function ChartSettings({ chartId, label, isDefault = false, tools, values, onToggle, children }) {
  const [chosen, choose] = useChartChoice()
  const shown = chosen === chartId || (!chosen && isDefault)
  return (
    <>
      <h3 className="group__title">Chart under the asset</h3>
      {shown
        ? <p className="group__hint">The {label.toLowerCase()} is shown now. The buttons above the chart switch between the charts at any time.</p>
        : <p><button type="button" className="btn btn--small" onClick={() => choose(chartId)}>Show the {label.toLowerCase()}</button></p>}
      {tools.length > 0 && (
        <>
          <h3 className="group__title">What it draws</h3>
          {tools.map((t) => (
            <label key={t.id} className="check" style={{ alignItems: 'flex-start' }}>
              <input type="checkbox" checked={!!values[t.id]} onChange={() => onToggle(t.id)} />
              <span><strong>{t.label}</strong><br /><span className="group__hint">{t.title}</span></span>
            </label>
          ))}
          <p className="group__hint">Kept in this browser; the same switches are in the row above the chart.</p>
        </>
      )}
      {children}
    </>
  )
}
