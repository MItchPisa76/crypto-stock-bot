/**
 * One-line recap of each plugin's settings, shown in its row on the Plugins tab. Every plugin writes its own line
 * in its ui/index.jsx `recap({ status, settings })`: `status` is the live status, `settings` the answer of
 * GET /api/settings. Returns null when there is nothing to say (the plugin is off).
 */

/** The recap line of plugin `name`, or null. `ui` = the plugins' own dashboard code (client/src/pluginUi.js PLUGIN_UI). */
export function pluginRecap(name, data, ui = {}) {
  const fn = ui[name]?.recap
  return fn ? fn(data) : null
}

/** True when the dashboard has a settings dialog for this plugin: the plugin's own `settings`, or its `colors`. */
export const hasSettings = (name, ui = {}) => typeof ui[name]?.settings === 'function' || (Array.isArray(ui[name]?.colors) && ui[name].colors.length > 0)
