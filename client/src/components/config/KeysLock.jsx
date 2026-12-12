import { PasswordForm } from './PasswordForm.jsx'

/**
 * The master password form for the real-money keys (the only ones behind it): unlock them after each start, or
 * choose the password (none yet; only where `create` is allowed, the Configuration section of the Settings tab). Nothing otherwise.
 */
export function KeysLock({ data, toast, load, create = false }) {
  if (!data) return null
  const done = (t) => { toast(t); load() }
  const fail = (t) => toast(t, true)
  if (create && data.state === 'none' && data.canSave) return <PasswordForm mode="create" minPassword={data.minPassword} onDone={done} onError={fail} />
  if (data.state === 'locked') return <PasswordForm mode="unlock" minPassword={data.minPassword} onDone={done} onError={fail} />
  return null
}
