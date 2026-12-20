import { useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { Dialog } from '../../../../client/src/components/Controls.jsx'
import { profilesOf, switchQuestion } from './text.js'

/**
 * Place 'top-bar': the strategy profile in use, and a picker to switch to another one (asks first).
 * Only a name while there is a single profile; manage them in the plugin's Settings on the Plugins tab.
 */
export default function ProfileSwitch({ status }) {
  const [ask, setAsk] = useState(null) // the profile name waiting for a yes
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const p = profilesOf(status)
  if (!p) return null
  const title = 'Strategy profile: which strategies, signals and options the assets follow. Manage them on the Plugins tab.'
  if ((p.names || []).length < 2) return <span className="pill" title={title}>Profile: {p.active}</span>

  const close = () => { setAsk(null); setError('') }
  const run = async () => {
    setWorking(true)
    setError('')
    try {
      await api.post('/api/strategy-profiles/switch', { name: ask })
      setAsk(null)
    } catch (e) {
      setError(e.message)
    } finally {
      setWorking(false)
    }
  }

  return (
    <>
      <label className="pill" title={title}>
        Profile
        <select value={p.active} aria-label="Strategy profile" onChange={(e) => e.target.value !== p.active && setAsk(e.target.value)}>
          {p.names.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <Dialog
        open={ask !== null}
        onClose={close}
        title={`Switch to the profile "${ask}"?`}
        actions={(
          <>
            <button type="button" className="btn btn--quiet" onClick={close}>Cancel</button>
            <button type="button" className="btn btn--solid" disabled={working} onClick={run}>{working ? 'Switching…' : 'Switch'}</button>
          </>
        )}
      >
        <p>{ask ? switchQuestion(ask) : ''}</p>
        {error && <p className="loss" role="alert">{error}</p>}
      </Dialog>
    </>
  )
}
