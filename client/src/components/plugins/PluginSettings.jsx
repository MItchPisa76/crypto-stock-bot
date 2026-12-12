import MarketClose from '../MarketClose.jsx'
import PaperReset from '../PaperReset.jsx'
import { DailySummary, EmailAlerts, TelegramAlerts } from './AlertSettings.jsx'
import StopDisplay from './StopDisplay.jsx'
import TradeCfd from './TradeCfd.jsx'
import { PLUGIN_UI } from '../../pluginUi.js'

/**
 * The settings form of one plugin, shown in its dialog on the Plugins tab.
 * `actions` are the save functions App.jsx builds (onEmail, onTelegram, onDaily...).
 */
export default function PluginSettings({ name, status, busy, onToast, actions }) {
  const a = actions || {}
  switch (name) {
    case 'market-close':
      return <MarketClose busy={busy} onToast={onToast} />
    case 'notify-email':
      return <EmailAlerts email={status.email} busy={busy} onEmail={a.onEmail} onTestEmail={a.onTestEmail} />
    case 'notify-telegram':
      return <TelegramAlerts telegram={status.telegram} busy={busy} onTelegram={a.onTelegram} onTelegramConnect={a.onTelegramConnect} onTelegramTest={a.onTelegramTest} />
    case 'daily-summary':
      return <DailySummary daily={status.daily} busy={busy} onDaily={a.onDaily} onDailyChannel={a.onDailyChannel} onDailyPreview={a.onDailyPreview} onDailySend={a.onDailySend} />
    case 'stop-display':
      return <StopDisplay busy={busy} onToast={onToast} />
    case 'trade-cfd':
      return <TradeCfd symbols={status.symbols} busy={busy} onToast={onToast} />
    case 'paper-reset':
      return <PaperReset status={status} busy={busy} onToast={onToast} />
    default: {
      // a plugin may bring its own form in its ui/index.jsx (`settings`), e.g. the chart plugins
      const Own = PLUGIN_UI[name]?.settings
      return Own ? <Own status={status} busy={busy} onToast={onToast} /> : <p className="group__hint">This plugin has no settings.</p>
    }
  }
}
