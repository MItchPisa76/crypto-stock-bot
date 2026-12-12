/**
 * Dashboard parts that plugins bring: a plugin may ship src/plugins/<name>/ui/index.jsx, whose default export
 * says what it adds ({ tabs: { <tab id>: Component } }). Vite finds those files when the dashboard is built;
 * a part is shown only while the server says its plugin is loaded (GET /api/plugins), so switching the plugin
 * off on the Plugins tab removes it after the restart.
 *
 * A plugin tab gets these props: status, selected (asset id), onSelect(id), onShowPosition(id),
 * onOpenPosition(id), busy, onToast(toast).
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
  const tabs = []
  for (const p of view?.plugins || []) {
    for (const t of p.tabs || []) {
      const Component = t.kind === 'tab' ? PLUGIN_UI[p.name]?.tabs?.[t.id] : null
      if (Component) tabs.push({ id: t.id, label: t.label, order: t.order ?? 100, Component })
    }
  }
  return tabs.sort((a, b) => a.order - b.order)
}

/** GET /api/plugins once (plugins change only with a restart); null until it answers. */
export function usePluginTabs() {
  const [tabs, setTabs] = useState(null)
  useEffect(() => {
    api.get('/api/plugins').then((view) => setTabs(pluginTabs(view))).catch(() => setTabs([]))
  }, [])
  return tabs
}
