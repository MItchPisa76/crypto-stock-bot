import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { accountOf, signOutOf, COOKIES_URL } from './account.js'
import { isGuest } from './guestSetup.js'
import { CANCEL_PATH, confirmed, infoRows } from './accountText.js'

/**
 * Place 'settings-section' (the Settings tab): this account's details and Cancel account.
 * Nothing outside a bot started by the accounts gateway. Cancel is a plain form sent to the gateway, which
 * stops this account's bot, sets its files aside and signs the person out.
 */
export default function AccountSettings({ status }) {
  if (isGuest(status)) return <GuestAccount status={status} />
  return <SignedInAccount status={status} />
}

/** A public bot (Public access, paper only): what is kept where, and End session. */
function GuestAccount({ status }) {
  return (
    <div className="group">
      <p className="group__hint">
        Public access: paper money only, no sign-in. This bot and its paper account, positions and trades exist only while
        the session runs, and are deleted from the server when you end it or some minutes after you close the tab.
        Your assets, their strategies, signal values and main settings are kept in this browser and loaded into your next
        public session. Clearing this site's data in the browser removes them.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <a className="btn btn--loss" href={signOutOf(status)}>End session</a>
        <a href={COOKIES_URL}>Cookie policy</a>
      </div>
    </div>
  )
}

function SignedInAccount({ status }) {
  const email = accountOf(status)
  const [info, setInfo] = useState(null)
  const [typed, setTyped] = useState('')
  useEffect(() => {
    if (!email) return
    api.get('/api/account').then(setInfo).catch(() => setInfo({ email }))
  }, [email])
  if (!email) return null
  const rows = infoRows(info || { email })
  const ready = confirmed(typed, email)
  return (
    <div className="group">
      <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '6px 16px', margin: '0 0 16px' }}>
        {rows.map(([name, value]) => [
          <dt key={`${name}-n`} className="group__hint">{name}</dt>,
          <dd key={`${name}-v`} style={{ margin: 0, overflowWrap: 'anywhere' }}>{value}</dd>,
        ])}
      </dl>
      <h4 className="group__title">Cancel account</h4>
      <p className="group__hint">
        This stops this account's bot and signs you out. Its open paper positions are not sold. Its files are kept aside
        on the server, so the owner can bring them back. Signing in again later starts a new, empty account.
      </p>
      <form method="post" action={CANCEL_PATH} style={{ display: 'grid', gap: 8, maxWidth: 420 }}>
        <label className="field" style={{ display: 'grid', gap: 6 }}>
          <span>Type {email} to confirm</span>
          <input name="confirm" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={email} autoComplete="off" spellCheck="false" />
        </label>
        <button className="btn btn--loss" type="submit" disabled={!ready}>Cancel my account</button>
      </form>
      <p className="group__hint" style={{ marginTop: 12 }}><a href={COOKIES_URL}>Cookie policy</a></p>
    </div>
  )
}
