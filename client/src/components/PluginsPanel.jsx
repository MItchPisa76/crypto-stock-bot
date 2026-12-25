import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import { Dialog } from './Controls.jsx'
import PluginSettings from './plugins/PluginSettings.jsx'
import { hasSettings, pluginRecap } from './plugins/recaps.js'
import { PLUGIN_UI } from '../pluginUi.js'

/** The sections of the tab, in the order of GROUPS in src/core/plugins/loader.js ("group" in plugin.json). */
const GROUPS = [
  { id: 'strategies', title: 'Strategies', hint: 'When to buy and sell. Choose one per asset and set its options on the Strategies tab.' },
  { id: 'connections', title: 'Connections', hint: 'Exchanges, brokers and data sources.' },
  { id: 'alerts', title: 'Alerts and messages', hint: 'Emails, Telegram messages and the daily summary.' },
  { id: 'display', title: 'Display', hint: 'What the dashboard and the messages show. They never change a trade.' },
  { id: 'trading', title: 'Trading', hint: 'Rules and tools for the paper account.' },
  { id: 'other', title: 'Other', hint: 'Plugins without a group in their plugin.json.' },
]

/** A plugin's state now and after the next start, in plain words. */
function stateOf(p) {
  if (p.loaded && p.next) return { text: 'On', dot: 'dot--on' }
  if (!p.loaded && !p.next) return { text: p.nextReason?.startsWith('needs') ? `Off: ${p.nextReason}` : 'Off', dot: 'dot--idle' }
  return { text: p.next ? 'On after a restart' : 'Off after a restart', dot: 'dot--warn' }
}

/**
 * The Plugins tab: every plugin found in src/plugins, what it adds, a recap of its settings, a Settings
 * button that opens its settings in a dialog, and an on/off switch saved in plugins.json. Plugins load
 * only at start-up, so switching one on or off applies after a restart; its settings apply at once.
 */
export default function PluginsPanel({ status, busy, onToast }) {
  const [data, setData] = useState(null)
  const [settings, setSettings] = useState(null) // GET /api/settings, for the recaps not in the status
  const [saving, setSaving] = useState('')
  const [asking, setAsking] = useState(null) // currency plugin about to be switched off
  const [open, setOpen] = useState(null) // plugin whose settings dialog is open
  const load = useCallback(() => Promise.all([
    api.get('/api/plugins').then(setData),
    api.get('/api/settings').then(setSettings),
  ]).catch((e) => onToast?.({ text: e.message, error: true })), [onToast])
  useEffect(() => { load() }, [load])
  const close = () => { setOpen(null); load() }
  if (!data) return <p className="group__hint">Loading the plugins…</p>

  const available = data.available || []
  const adds = Object.fromEntries((data.plugins || []).map((p) => [p.name, p.adds || []]))
  const failed = Object.fromEntries((data.off || []).filter((o) => o.reason?.startsWith('failed')).map((o) => [o.name, o.reason]))
  const restart = available.some((p) => p.loaded !== p.next)

  const toggle = async (p, enabled) => {
    setSaving(p.name)
    try {
      await api.post(`/api/plugins/${encodeURIComponent(p.name)}`, { enabled })
      onToast?.({ text: `${p.name} switched ${enabled ? 'on' : 'off'}. Restart the bot to apply it.` })
      await load()
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    } finally {
      setSaving('')
    }
  }

  return (
    <div className="conns">
      <div className="conns__head">
        <p className="group__hint" style={{ margin: 0 }}>
          Extra features you can switch on or off. The core (prices, strategies, paper trading, risk limits and real-money safety) always stays on.
          Your choices are saved in plugins.json and apply when the bot starts again.
        </p>
        <button className="btn btn--small" disabled={busy} onClick={load}>Refresh</button>
      </div>
      {restart && (
        <p className="group__hint" role="status">
          <strong>Restart the bot to apply your changes</strong> (<code>npm run stop</code>, then <code>npm start</code>, or /reset in Telegram).
        </p>
      )}
      {available.length === 0 ? (
        <p className="group__hint">No plugins found in src/plugins.</p>
      ) : GROUPS.filter((g) => available.some((p) => (p.group || 'other') === g.id)).map((g) => (
        <section key={g.id} className="conns__group">
          <h3 className="group__title">{g.title}</h3>
          <p className="group__hint">{g.hint}</p>
        <ul className="conn__list">
          {available.filter((p) => (p.group || 'other') === g.id).map((p) => {
            const s = stateOf(p)
            const wanted = p.env ? p.env === 'enabled' : (p.saved ?? p.enabledByDefault)
            return (
              <li key={p.name} className="conn">
                <span className={`dot ${s.dot}`} aria-hidden="true" />
                <div className="conn__main">
                  <div className="conn__title"><strong>{p.name}</strong><span>v{p.version}</span></div>
                  <div className="conn__how">{p.description}</div>
                  {p.loaded && pluginRecap(p.name, { status, settings }, PLUGIN_UI) && (
                    <div className="conn__recap"><strong>Now:</strong> {pluginRecap(p.name, { status, settings }, PLUGIN_UI)}</div>
                  )}
                  {p.loaded && adds[p.name]?.length > 0 && (
                    <div className="conn__assets">
                      {adds[p.name].map((a) => <span key={a} className="chip">{a}</span>)}
                    </div>
                  )}
                  {p.needs.length > 0 && <div className="conn__how">Needs: {p.needs.join(', ')}</div>}
                  {failed[p.name] && <div className="conn__error loss">Could not load: {failed[p.name].replace(/^failed: /, '')}</div>}
                  {p.note && <div className="conn__error loss" role="status">{p.note}</div>}
                  {p.env && (
                    <div className="conn__how">
                      Set by PLUGINS_{p.env === 'enabled' ? 'ENABLED' : 'DISABLED'} in .env, which wins over this switch. Change it there.
                    </div>
                  )}
                </div>
                <div className="conn__side">
                  <span className="conn__state">{s.text}</span>
                  {p.loaded && hasSettings(p.name, PLUGIN_UI) && (
                    <button type="button" className="btn btn--small" onClick={() => setOpen(p)}>Settings</button>
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={wanted}
                      disabled={busy || !!p.env || saving === p.name}
                      onChange={(e) => (p.currency && !e.target.checked ? setAsking(p) : toggle(p, e.target.checked))}
                      aria-label={`${p.name} on`}
                    />
                    <span>On</span>
                  </label>
                </div>
              </li>
            )
          })}
        </ul>
        </section>
      ))}
      <Dialog
        open={!!asking}
        onClose={() => setAsking(null)}
        title={asking ? `Switch off ${asking.currency}?` : ''}
        actions={(
          <>
            <button type="button" className="btn btn--quiet" onClick={() => setAsking(null)}>Cancel</button>
            <button type="button" className="btn btn--solid" onClick={() => { toggle(asking, false); setAsking(null) }}>Switch off</button>
          </>
        )}
      >
        {asking && (
          <p>
            After a restart nothing in {asking.currency} exists in the bot: no assets, positions, trades, paper cash or totals, and no new trades.
            Open paper positions are paused, not sold. Nothing is deleted: switch the plugin on again and it all comes back.
            With an open real-money position in {asking.currency} the switch is refused until you close it.
          </p>
        )}
      </Dialog>
      <Dialog
        open={!!open}
        onClose={close}
        wide
        title={open ? `${open.name} settings` : ''}
        actions={<button type="button" className="btn btn--solid" onClick={close}>Done</button>}
      >
        {open && (
          <div className="group">
            <PluginSettings name={open.name} status={status} busy={busy} onToast={onToast} />
          </div>
        )}
      </Dialog>
    </div>
  )
}
