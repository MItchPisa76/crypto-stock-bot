import { useState } from 'react'
import { api } from '../api.js'
import { Dialog } from './Controls.jsx'
import { ServiceCard } from './config/ServiceCard.jsx'
import { KeysLock } from './config/KeysLock.jsx'
import { useSecrets } from './config/useSecrets.js'
import { NOT_CONNECTIONS } from '../connectionSettings.js'

/**
 * Configuration section (Settings tab): the master password (choose / unlock), the dashboard password and Export to .env.
 * The keys of each exchange, broker, alert channel and data source are on the Connections tab (Settings on each row).
 */
export default function Configuration({ onToast, onConnections }) {
  const toast = (text, isError) => onToast({ text, error: !!isError })
  const secrets = useSecrets(toast)
  const [exporting, setExporting] = useState(false)
  const [typed, setTyped] = useState('')
  const { data, error } = secrets

  if (error) return <p className="loss">{error}</p>
  if (!data) return <p className="group__hint">Loading…</p>

  const doExport = async () => {
    try {
      const r = await api.post('/api/secrets/export', { confirm: typed })
      toast(`${r.names.length} value${r.names.length === 1 ? '' : 's'} written to ${r.file}`)
      setExporting(false); setTyped('')
    } catch (e) { toast(e.message, true) }
  }
  const own = data.services.filter((s) => NOT_CONNECTIONS.includes(s.id))

  return (
    <div className="cfg">
      <div className="cfg__intro">
        <p className="group__hint">
          The keys of each exchange, broker, alert channel and data source are on the{' '}
          {onConnections ? <button type="button" className="linklike" onClick={onConnections}>Connections tab</button> : 'Connections tab'}:
          press <strong>Settings</strong> on its row. Here: the master password for real-money keys (the only ones that need unlocking after a start), the dashboard password and Export to .env.
          Saving never starts real trading: LIVE_TRADING stays a setting in .env that needs a restart.
        </p>
        {data.demo && <p className="cfg__warning" role="note">Demo mode: values are kept in memory only, nothing is written to disk and tests make no real connection.</p>}
        {data.remote && !data.canSave && <p className="cfg__warning" role="alert">The dashboard is reachable from other computers and has no DASHBOARD_TOKEN, so keys cannot be saved here. Set DASHBOARD_TOKEN in .env and restart.</p>}
        {data.restartNeeded.length > 0 && <p className="cfg__warning" role="status">Restart the bot to use the new values of: {data.restartNeeded.join(', ')}.</p>}
      </div>

      <KeysLock data={data} toast={toast} load={secrets.load} create />
      {data.state === 'unlocked' && <p className="group__hint">Real-money keys are unlocked and in use.</p>}

      <div className="cfg__grid">
        {own.map((s) => <ServiceCard key={s.id} {...secrets.cardProps(s)} />)}
      </div>

      {!data.memoryOnly && data.state !== 'locked' && (
        <section className="cfg__card">
          <h3 className="group__title">Export to .env</h3>
          <p className="group__hint">Writes every saved value into the .env file as plain text, replacing the same names there. Anyone who can read that file sees your keys.</p>
          <div><button className="btn" disabled={!data.canSave} onClick={() => setExporting(true)}>Export to .env…</button></div>
        </section>
      )}

      <Dialog
        open={exporting}
        onClose={() => { setExporting(false); setTyped('') }}
        title="Write your keys to .env as plain text?"
        actions={
          <>
            <button className="btn" onClick={() => { setExporting(false); setTyped('') }}>Cancel</button>
            <button className="btn btn--solid" disabled={typed !== 'EXPORT'} onClick={doExport}>Export</button>
          </>
        }
      >
        <p className="loss"><strong>Warning:</strong> .env is not encrypted. Anyone or any program that can read the bot&apos;s folder can then read these keys. Never commit or share it.</p>
        <p>Type <strong>EXPORT</strong> to confirm.</p>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type EXPORT" autoComplete="off" />
      </Dialog>
    </div>
  )
}
