import { useCallback, useState } from 'react'
import { dateTime } from '../../format.js'

/**
 * Parts shared by the alert plugins' Settings forms (notify-email, notify-telegram, daily-summary; each form lives
 * in its plugin's ui/). Plugins never import each other, so what two of them share stays here in the core.
 */

export const EMAIL_CHOICES = [
  { value: 'trade', name: 'Buys and sells', desc: 'Every position opened or closed, including stop-loss, take-profit and trailing stop.' },
  { value: 'approval', name: 'Orders waiting for you', desc: 'In "Ask first" mode, when a buy or sell needs your approval.' },
  { value: 'signal', name: 'Signals', desc: 'In "Alerts only" mode, when the strategy would buy or sell.' },
]

/** Runs one save of a form: the form is busy while it runs, then a toast with `doneText` (none when null) or the error. */
export function useAct(onToast) {
  const [working, setWorking] = useState(false)
  const act = useCallback(async (doneText, fn) => {
    setWorking(true)
    try {
      await fn()
      if (doneText) onToast?.({ text: doneText })
    } catch (e) {
      onToast?.({ text: e.message, error: true })
    } finally {
      setWorking(false)
    }
  }, [onToast])
  return [working, act]
}

export function AlertEvents({ name, prefs, busy, onChange }) {
  const toggle = (ev) => onChange({ events: prefs.events.includes(ev) ? prefs.events.filter((e) => e !== ev) : [...prefs.events, ev] })
  return (
    <div className={`choice ${prefs.on ? '' : 'choice--off'}`} role="group" aria-label={`${name}: send me`}>
      {EMAIL_CHOICES.map((c) => (
        <label key={c.value}>
          <input type="checkbox" disabled={busy || !prefs.on} checked={prefs.events.includes(c.value)} onChange={() => toggle(c.value)} />
          <span className="choice__name">{c.name}</span>
          <span className="choice__desc">{c.desc}</span>
        </label>
      ))}
    </div>
  )
}

export function AlertFooter({ prefs, what, grouping }) {
  return (
    <>
      <p className="group__hint">
        {grouping} at most {prefs.maxPerHour} {what} an hour.
        {prefs.lastSentAt ? ` Last one sent ${dateTime(prefs.lastSentAt)}.` : ''}
      </p>
      {prefs.lastError && <p className="loss" role="alert" style={{ fontSize: 13, margin: '0 0 8px' }}>The last one failed: {prefs.lastError.message}</p>}
    </>
  )
}
