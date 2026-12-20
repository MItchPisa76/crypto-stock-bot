import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { Dialog } from '../../../../client/src/components/Controls.jsx'
import { dateTime } from '../../../../client/src/format.js'
import { profilesOf, summaryText, switchQuestion } from './text.js'

/**
 * The plugin's Settings dialog on the Plugins tab: the list of strategy profiles with Switch, Rename and
 * Delete, and a form for a new one (a copy of the profile in use, or every strategy with its defaults).
 * The strategies and options themselves are changed as usual, on the Strategies tab: they go to the profile in use.
 */
export default function ProfilesSettings({ status, busy, onToast }) {
  const [list, setList] = useState(null)
  const [name, setName] = useState('')
  const [from, setFrom] = useState('current')
  const [ask, setAsk] = useState(null) // { kind: 'switch' | 'delete' | 'rename', name }
  const [renameTo, setRenameTo] = useState('')
  const [working, setWorking] = useState(false)
  const p = profilesOf(status)
  const names = (p?.names || []).join('|')

  // read again when the list or the profile in use changes (also from the top bar)
  useEffect(() => {
    if (!p) return
    api.get('/api/strategy-profiles').then((r) => setList(r.profiles)).catch(() => {})
  }, [p?.active, names]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return null

  const send = async (path, body, done) => {
    setWorking(true)
    try {
      const r = await api.post(`/api/strategy-profiles/${path}`, body)
      setList(r.profiles)
      setAsk(null)
      onToast?.({ text: done })
      return true
    } catch (e) {
      onToast?.({ text: e.message, error: true })
      return false
    } finally {
      setWorking(false)
    }
  }

  const create = async (e) => {
    e.preventDefault()
    if (await send('create', { name, from }, `Profile "${name.trim()}" saved`)) setName('')
  }
  const confirm = () => {
    if (ask.kind === 'switch') return send('switch', { name: ask.name }, `Profile "${ask.name}" in use`)
    if (ask.kind === 'delete') return send('delete', { name: ask.name }, `Profile "${ask.name}" deleted`)
    return send('rename', { name: ask.name, to: renameTo }, `Profile renamed to "${renameTo.trim()}"`)
  }
  const off = busy || working

  return (
    <>
      <h3 className="group__title">Strategy profiles</h3>
      <p className="group__hint">
        Each profile keeps which strategy every asset follows, the strategy options and the position signals.
        Changes on the Strategies tab go to the profile in use. The account, its positions and the connections are the same for every profile.
      </p>
      <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0', display: 'grid', gap: 8 }}>
        {(list || []).map((r) => (
          <li key={r.name} style={{ border: '1px solid var(--rule)', borderRadius: 10, padding: '8px 12px', display: 'grid', gap: 4 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <strong>{r.name}</strong>
              {r.active ? <span className="pill">In use</span> : null}
              {!r.active && r.savedAt ? <span className="group__hint">Saved {dateTime(r.savedAt)}</span> : null}
              <span style={{ flex: 1 }} />
              {!r.active && <button type="button" className="btn btn--small" disabled={off} onClick={() => setAsk({ kind: 'switch', name: r.name })}>Switch</button>}
              <button type="button" className="btn btn--small btn--quiet" disabled={off} onClick={() => { setRenameTo(r.name); setAsk({ kind: 'rename', name: r.name }) }}>Rename</button>
              {!r.active && <button type="button" className="btn btn--small btn--quiet" disabled={off} onClick={() => setAsk({ kind: 'delete', name: r.name })}>Delete</button>}
            </div>
            <span className="group__hint">{summaryText(r.summary, status)}</span>
          </li>
        ))}
      </ul>

      <form onSubmit={create} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '10px 0' }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New profile name" aria-label="New profile name" maxLength={40} style={{ flex: '1 1 200px', width: 'auto' }} />
        <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Start the new profile from">
          <option value="current">Copy of "{p.active}"</option>
          <option value="defaults">Every strategy with its defaults</option>
        </select>
        <button type="submit" className="btn btn--small btn--solid" disabled={off || !name.trim()}>Save as a new profile</button>
      </form>
      <p className="group__hint">A new profile is not used until you switch to it, here or in the top bar.</p>

      <Dialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        title={!ask ? '' : ask.kind === 'switch' ? `Switch to the profile "${ask.name}"?` : ask.kind === 'delete' ? `Delete the profile "${ask.name}"?` : `Rename "${ask.name}"`}
        actions={(
          <>
            <button type="button" className="btn btn--quiet" onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" className={`btn ${ask?.kind === 'delete' ? 'btn--loss' : 'btn--solid'}`} disabled={working || (ask?.kind === 'rename' && !renameTo.trim())} onClick={confirm}>
              {ask?.kind === 'switch' ? 'Switch' : ask?.kind === 'delete' ? 'Delete' : 'Rename'}
            </button>
          </>
        )}
      >
        {ask?.kind === 'switch' && <p>{switchQuestion(ask.name)}</p>}
        {ask?.kind === 'delete' && <p>Its strategies and options are gone for good. The other profiles and the account are not touched.</p>}
        {ask?.kind === 'rename' && <input value={renameTo} onChange={(e) => setRenameTo(e.target.value)} aria-label="New name" maxLength={40} />}
      </Dialog>
    </>
  )
}
