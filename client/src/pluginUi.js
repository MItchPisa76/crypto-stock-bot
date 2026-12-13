/**
 * Dashboard parts that plugins bring: a plugin may ship src/plugins/<name>/ui/index.jsx, whose default export
 * says what it adds ({ tabs: { <tab id>: Component }, charts: { <chart id>: { Component, Legend } },
 * panels: { <place>: Component } }). Vite finds those files when the dashboard is built;
 * a part is shown only while the server says its plugin is loaded (GET /api/plugins), so switching the plugin
 * off on the Plugins tab removes it after the restart.
 *
 * A plugin tab gets these props: status, selected (asset id), onSelect(id), onShowPosition(id),
 * onOpenPosition(id), busy, onToast(toast).
 * A chart tool (api.chart) and its Legend get: status, symbol (the shown asset id), position (its open position or
 * null), markers (its buys and sells), fastLabel, slowLabel (the strategy's two line names).
 * A panel (api.panel) shows in a named place of the dashboard. The one place so far is 'open-position', in the
 * Open a position form: it gets `draft` = { assetId, price, short, leverage, value, stopPct, takeProfitPct,
 * trailPct, feePct, liquidationPrice } (fractions, 0.02 = 2%), new on every change of the form. The place
 * 'open-position-fields' adds a field to that form: props `draft` { assetId, short, canShort }, `values` and
 * `onChange(patch)`; the values are sent with POST /api/open (the server reads only the fields it knows).
 * A plugin may also export `settings` (its form in the Settings dialog on the Plugins tab; props: status, busy,
 * onToast) and `recap({ status, settings })` (the one-line "Now:" text in its row). Both only while it is loaded.
 */
import { useEffect, useState } from 'react'
import { api } from './api.js'
import { pluginCharts, pluginNameOf, pluginPanels, pluginTabs } from './pluginParts.js'

const found = import.meta.glob('../../src/plugins/*/ui/index.jsx', { eager: true })

/** { 'view-orbit': { tabs: {...} }, ... }: the plugin name is the folder name. */
export const PLUGIN_UI = Object.fromEntries(Object.entries(found).map(([file, mod]) => [pluginNameOf(file), mod.default || {}]))

/** GET /api/plugins once (plugins change only with a restart): { tabs, charts, panels }, all null until it answers. */
export function usePluginParts() {
  const [parts, setParts] = useState({ tabs: null, charts: null, panels: null })
  useEffect(() => {
    api.get('/api/plugins')
      .then((view) => setParts({ tabs: pluginTabs(view, PLUGIN_UI), charts: pluginCharts(view, PLUGIN_UI), panels: pluginPanels(view, PLUGIN_UI) }))
      .catch(() => setParts({ tabs: [], charts: [], panels: [] }))
  }, [])
  return parts
}
