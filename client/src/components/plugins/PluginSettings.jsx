import { PLUGIN_UI } from '../../pluginUi.js'
import { colorList } from '../../pluginColors.js'
import PluginColors from './PluginColors.jsx'

/**
 * The settings of one plugin, shown in its dialog on the Plugins tab: its form, then the Colors part when its
 * ui/index.jsx lists colors (PluginColors.jsx).
 */
export default function PluginSettings(props) {
  const colors = colorList(PLUGIN_UI[props.name])
  return (
    <>
      <PluginForm {...props} colors={colors.length > 0} />
      {colors.length > 0 && <PluginColors plugin={props.name} colors={colors} />}
    </>
  )
}

/** The settings form: every plugin brings its own in its ui/index.jsx (`settings`), e.g. market-close or notify-email. */
function PluginForm({ name, status, busy, onToast, colors }) {
  const Own = PLUGIN_UI[name]?.settings
  if (Own) return <Own status={status} busy={busy} onToast={onToast} />
  return colors ? null : <p className="group__hint">This plugin has no settings.</p>
}
