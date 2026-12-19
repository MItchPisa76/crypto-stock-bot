import { api } from '../../../../client/src/api.js'
import { AlertEvents, AlertFooter, useAct } from '../../../../client/src/components/plugins/alertParts.jsx'

/** Settings of the notify-email plugin (its dialog on the Plugins tab): on / off, which alerts, a test email. */
export default function EmailAlerts({ status, busy: appBusy, onToast }) {
  const email = status?.email
  const [working, act] = useAct(onToast)
  const busy = appBusy || working
  if (!email) return null
  const onEmail = (patch) => act(patch.on === false ? 'Email alerts off' : patch.on ? 'Email alerts on' : null, () => api.post('/api/settings', { email: patch }))
  const onTestEmail = () => act(`Test email sent to ${email.to}`, () => api.post('/api/email/test'))
  if (!email.configured) {
    return (
      <>
        <h3 className="group__title">Email alerts</h3>
        <p className="group__hint">
          Get an email when the bot buys or sells, or needs your approval. Not set up yet: add these lines to your .env file and restart.
          For Gmail, the password is an app password (Google account, Security, 2-Step Verification, App passwords), not your normal one.
        </p>
        <pre className="snippet">{'SMTP_USER=you@gmail.com\nSMTP_PASS=abcd efgh ijkl mnop\nEMAIL_TO=you@gmail.com'}</pre>
      </>
    )
  }
  return (
    <>
      <h3 className="group__title">Email alerts</h3>
      <label className="check">
        <input type="checkbox" checked={email.on} disabled={busy} onChange={(e) => onEmail({ on: e.target.checked })} />
        <span>Email me at <strong>{email.to}</strong></span>
      </label>
      <AlertEvents name="Email" prefs={email} busy={busy} onChange={onEmail} />
      <AlertFooter prefs={email} what="emails" grouping="Alerts a few seconds apart arrive in one email," />
      <button className="btn btn--small" disabled={busy} onClick={onTestEmail}>Send a test email</button>
    </>
  )
}
