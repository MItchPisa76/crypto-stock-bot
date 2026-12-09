import { PasswordForm } from './PasswordForm.jsx'

/**
 * The master password form when the saved keys need it: choose one (none yet) or unlock them (after each start).
 * Nothing when they are unlocked, or when keys cannot be saved from this browser.
 */
export function KeysLock({ data, toast, load }) {
  if (!data) return null
  const done = (t) => { toast(t); load() }
  const fail = (t) => toast(t, true)
  if (data.state === 'none' && data.canSave) return <PasswordForm mode="create" minPassword={data.minPassword} onDone={done} onError={fail} />
  if (data.state === 'locked') return <PasswordForm mode="unlock" minPassword={data.minPassword} onDone={done} onError={fail} />
  return null
}
