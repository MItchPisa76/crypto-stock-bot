import { useState } from 'react'
import { api } from '../../api.js'

/** Choose the master password, or unlock the saved keys with it (Configuration section (Settings tab) and Settings dialogs). */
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
      onDone(create ? 'Master password set. You can save real-money keys now.' : 'Real-money keys unlocked')
    } catch (err) { onError(err.message) } finally { setBusy(false) }
  }
  return (
    <form className="cfg__card cfg__lock" onSubmit={submit}>
      <h3 className="group__title">{create ? 'Master password for real-money keys' : 'Unlock real-money keys'}</h3>
      <p className="group__hint">
        {create
          ? `Only real-money keys need it: they are encrypted with this password (at least ${minPassword} characters) in data/secrets.enc.json, and after each start of the bot you unlock them here; the password is kept in memory only. Demo and paper keys, market data, alerts and the rest are saved without it (data/secrets.local.json) and work right after a start. If you forget the password, the real-money keys cannot be recovered: you would save them again.`
          : 'Your real-money keys are encrypted. Unlock them to trade real money; until then the real-money .env values are used. Your other saved keys are already in use.'}
      </p>
      <label className="cfg__pw">{create ? 'Choose a master password' : 'Master password'}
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

