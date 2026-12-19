import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { useAct } from '../../../../client/src/components/plugins/alertParts.jsx'

/** Settings of the daily-summary plugin (its dialog on the Plugins tab): channels, time, preview, send now. */
export default function DailySummary({ status, busy: appBusy, onToast }) {
  const daily = status?.daily
  const [working, act] = useAct(onToast)
  const busy = appBusy || working
  const onDaily = (patch) => act(`Daily summary at ${patch.time}`, () => api.post('/api/settings', { daily: patch }))
  const onDailyChannel = (ch, on) => act(`Daily summary ${on ? 'on' : 'off'} ${ch === 'email' ? 'by email' : 'in Telegram'}`, () => api.post('/api/settings', { [ch]: { daily: on } }))
  const onDailyPreview = async () => { try { return (await api.get('/api/daily-summary')).text } catch (e) { onToast?.({ text: e.message, error: true }); return null } }
  const onDailySend = () => act(null, async () => { const r = await api.post('/api/daily-summary/send'); onToast?.({ text: `Daily summary sent ${r.sent.map((c) => (c === 'email' ? 'by email' : 'to Telegram')).join(' and ')}` }) })
  const [time, setTime] = useState(daily?.time || '23:55')
  const [preview, setPreview] = useState(null)
  useEffect(() => { if (daily?.time) setTime(daily.time) }, [daily?.time])
  if (!daily) return null
  const ch = daily.channels || {}
  const any = Object.values(ch).some((c) => c.configured)
  const row = (key, name) => {
    const c = ch[key] || {}
    return (
      <label className="check" key={key}>
        <input type="checkbox" disabled={busy || !c.configured || !c.on} checked={!!c.daily && c.configured && c.on} onChange={(e) => onDailyChannel(key, e.target.checked)} />
        <span>{name}{!c.configured ? <span style={{ color: 'var(--ink-2)' }}> (set it up above first)</span> : !c.on ? <span style={{ color: 'var(--ink-2)' }}> (switched off above)</span> : ''}</span>
      </label>
    )
  }
  return (
    <>
      <h3 className="group__title">Daily summary</h3>
      <p className="group__hint">
        One message at the end of each day: the account value and the day's change, today's trades with the best and worst, and the open positions.
        {any ? '' : ' Set up email or Telegram first (their plugins on this tab) to receive it.'}
      </p>
      {ch.email && row('email', 'By email')}
      {ch.telegram && row('telegram', 'In Telegram')}
      <div className="daily__time">
        <label htmlFor="daily-time">Send at</label>
        <input
          id="daily-time" type="time" value={time} disabled={busy}
          onChange={(e) => setTime(e.target.value)}
          onBlur={() => time && time !== daily.time && onDaily({ time })}
        />
        <span className="group__hint" style={{ margin: 0 }}>{daily.tz} time{daily.lastDay ? `. Last sent for ${daily.lastDay}` : ''}</span>
      </div>
      {daily.lastError && <p className="loss" role="alert" style={{ fontSize: 13, margin: '0 0 8px' }}>The last summary failed: {daily.lastError.message}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn--small" disabled={busy} onClick={async () => setPreview(preview ? null : await onDailyPreview())}>{preview ? 'Hide preview' : 'Preview today'}</button>
        <button className="btn btn--small" disabled={busy || !any} onClick={onDailySend}>Send now</button>
      </div>
      {preview && <pre className="snippet" style={{ marginTop: 10 }}>{preview}</pre>}
    </>
  )
}

