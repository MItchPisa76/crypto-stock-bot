/**
 * The pure part of client/src/pluginUi.js (no Vite here, so the tests can import it): join what the server
 * lists in GET /api/plugins with the dashboard code the plugins ship (`ui` = { <plugin name>: its ui/index.jsx
 * default export }). A part the server lists but the plugin has no code for is left out.
 */

/** The tabs of the loaded plugins that have a dashboard part, in their order: [{ id, label, order, Component }]. */
export function pluginTabs(view, ui) {
  return partsOf(view, ui, 'tab', (code, id) => {
    const Component = code.tabs?.[id]
    return Component ? { Component } : null
  })
}

/** The chart tools of the loaded plugins, in their order: [{ id, label, order, Component, Legend }]. */
export function pluginCharts(view, ui) {
  return partsOf(view, ui, 'chart', (code, id) => {
    const chart = code.charts?.[id]
    return chart?.Component ? { Component: chart.Component, Legend: chart.Legend || null } : null
  })
}

/** The panels of the loaded plugins, in their order: [{ id, label, order, Component }] (id = the place they show in). */
export function pluginPanels(view, ui) {
  return partsOf(view, ui, 'panel', (code, id) => {
    const Component = code.panels?.[id]
    return Component ? { Component } : null
  })
}

/** What the server lists with this kind, joined with the plugin's dashboard code. */
function partsOf(view, ui, kind, pick) {
  const out = []
  for (const p of view?.plugins || []) {
    for (const t of p.tabs || []) {
      const part = t.kind === kind ? pick(ui?.[p.name] || {}, t.id) : null
      if (part) out.push({ id: t.id, label: t.label, order: t.order ?? 100, ...part })
    }
  }
  return out.sort((a, b) => a.order - b.order)
}

/** The plugin name of a found file: '../../src/plugins/view-orbit/ui/index.jsx' -> 'view-orbit'. */
export const pluginNameOf = (file) => file.split('/').at(-3)

/** The plugin board view shown for `view` ('board:<label>', saved in bot-view), or null (an unknown label = the asset view). */
export function boardOf(view, boards = []) {
  if (typeof view !== 'string' || !view.startsWith('board:')) return null
  return boards.find((b) => `board:${b.label}` === view) || null
}
