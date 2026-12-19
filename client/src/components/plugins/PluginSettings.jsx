import { DailySummary, EmailAlerts, TelegramAlerts } from './AlertSettings.jsx'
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

/**
 * The settings form. The alert plugins' forms are still here, since they use the save functions App.jsx builds
 * (`actions`: onEmail, onTelegram, onDaily...); every other plugin brings its own in its ui/index.jsx.
 */
function PluginForm({ name, status, busy, onToast, actions, colors }) {
  const a = actions || {}
  switch (name) {
    case 'notify-email':
      return <EmailAlerts email={status.email} busy={busy} onEmail={a.onEmail} onTestEmail={a.onTestEmail} />
    case 'notify-telegram':
      return <TelegramAlerts telegram={status.telegram} busy={busy} onTelegram={a.onTelegram} onTelegramConnect={a.onTelegramConnect} onTelegramTest={a.onTelegramTest} />
    case 'daily-summary':
      return <DailySummary daily={status.daily} busy={busy} onDaily={a.onDaily} onDailyChannel={a.onDailyChannel} onDailyPreview={a.onDailyPreview} onDailySend={a.onDailySend} />
    default: {
      // a plugin brings its own form in its ui/index.jsx (`settings`), e.g. market-close or the chart plugins
      const Own = PLUGIN_UI[name]?.settings
      if (Own) return <Own status={status} busy={busy} onToast={onToast} />
      return colors ? null : <p className="group__hint">This plugin has no settings.</p>
    }
  }
}
