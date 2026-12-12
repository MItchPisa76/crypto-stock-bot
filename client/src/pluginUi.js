/**
 * Dashboard parts that plugins bring: a plugin may ship src/plugins/<name>/ui/index.jsx, whose default export
 * says what it adds ({ tabs: { <tab id>: Component }, charts: { <chart id>: { Component, Legend } } }). Vite finds those files when the dashboard is built;
 * a part is shown only while the server says its plugin is loaded (GET /api/plugins), so switching the plugin
 * off on the Plugins tab removes it after the restart.
 *
 * A plugin tab gets these props: status, selected (asset id), onSelect(id), onShowPosition(id),
 * onOpenPosition(id), busy, onToast(toast).
 * A chart tool (api.chart) and its Legend get: status, symbol (the shown asset id), position (its open position or
 * null), markers (its buys and sells), fastLabel, slowLabel (the strategy's two line names).
 */
import { useEffect, useState } from 'react'
import { api } from './api.js'

const found = import.meta.glob('../../src/plugins/*/ui/index.jsx', { eager: true })

/** { 'view-orbit': { tabs: {...} }, ... }: the plugin name is the folder name. */
export const PLUGIN_UI = Object.fromEntries(
  Object.entries(found).map(([file, mod]) => [file.split('/').at(-3), mod.default || {}]),
)

/** The tabs of the loaded plugins that have a dashboard part, in their order: [{ id, label, Component }]. */
export function pluginTabs(view) {
  return partsOf(view, 'tab', (ui, id) => {
    const Component = ui.tabs?.[id]
    return Component ? { Component } : null
  })
}

/** The chart tools of the loaded plugins, in their order: [{ id, label, Component, Legend }]. */
export function pluginCharts(view) {
  return partsOf(view, 'chart', (ui, id) => {
    const chart = ui.charts?.[id]
    return chart?.Component ? { Component: chart.Component, Legend: chart.Legend || null } : null
  })
}

/** What the server lists with this kind, joined with the plugin's dashboard code; parts without code are left out. */
function partsOf(view, kind, pick) {
  const out = []
  for (const p of view?.plugins || []) {
    for (const t of p.tabs || []) {
      const part = t.kind === kind ? pick(PLUGIN_UI[p.name] || {}, t.id) : null
      if (part) out.push({ id: t.id, label: t.label, order: t.order ?? 100, ...part })
    }
  }
  return out.sort((a, b) => a.order - b.order)
}

/** GET /api/plugins once (plugins change only with a restart): { tabs, charts }, both null until it answers. */
export function usePluginParts() {
  const [parts, setParts] = useState({ tabs: null, charts: null })
  useEffect(() => {
    api.get('/api/plugins')
      .then((view) => setParts({ tabs: pluginTabs(view), charts: pluginCharts(view) }))
      .catch(() => setParts({ tabs: [], charts: [] }))
  }, [])
  return parts
}
