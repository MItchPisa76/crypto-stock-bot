import { useState } from 'react'
import { api } from '../../api.js'

/** Choose the master password, or unlock the saved keys with it (Configuration tab and Settings dialogs). */
export function PasswordForm({ mode, minPassword, onDone, onError }) {
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const create = mode === 'create'
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await (create ? api.post('/api/secrets/create', { password: pw, confirm: again }) : api.post('/api/secrets/unlock', { password: pw }))
      setPw(''); setAgain('')
      onDone(create ? 'Master password set. You can save keys now.' : 'Saved keys unlocked')
    } catch (err) { onError(err.message) } finally { setBusy(false) }
  }
  return (
    <form className="cfg__card cfg__lock" onSubmit={submit}>
      <h3 className="group__title">{create ? 'Choose a master password' : 'Unlock saved keys'}</h3>
      <p className="group__hint">
        {create
          ? `Keys you save here are encrypted with this password (at least ${minPassword} characters) in data/secrets.enc.json. After each start of the bot, unlock them here with this password; it is kept in memory only. If you forget it, the saved keys cannot be recovered: you would save them again.`
          : 'Your saved keys are encrypted. Until you unlock them, values from .env are used.'}
      </p>
      <label className="cfg__pw">Choose a master password
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={create ? 'new-password' : 'current-password'} />
      </label>
      {create && (
        <label className="cfg__pw">Same password again
          <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        </label>
      )}
      <div><button className="btn btn--solid" disabled={busy || !pw || (create && !again)}>{busy ? 'Working…' : create ? 'Set password' : 'Unlock'}</button></div>
    </form>
  )
}

