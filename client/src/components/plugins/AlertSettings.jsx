import { useEffect, useState } from 'react'
import { dateTime } from '../../format.js'

/**
 * Settings forms of the alert plugins (notify-email, notify-telegram, daily-summary), shown in their
 * dialog on the Plugins tab. Each form gets the plugin's status and the actions to save its settings.
 */

export const EMAIL_CHOICES = [
  { value: 'trade', name: 'Buys and sells', desc: 'Every position opened or closed, including stop-loss, take-profit and trailing stop.' },
  { value: 'approval', name: 'Orders waiting for you', desc: 'In "Ask first" mode, when a buy or sell needs your approval.' },
  { value: 'signal', name: 'Signals', desc: 'In "Alerts only" mode, when the strategy would buy or sell.' },
]

function AlertEvents({ name, prefs, busy, onChange }) {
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

function AlertFooter({ prefs, what, grouping }) {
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

export const MOVE_CHOICES = [
  { value: 'gainLoss', name: 'Losing or winning (recommended)', hint: (l, g) => `A red message when a position falls below −${l}%, a green one when it rises above +${g}%.` },
  { value: 'recover', name: 'Losing, then back', hint: (l) => `A red message when a position falls below −${l}%, a green one when it climbs back above −${l}%.` },
  { value: 'account', name: 'Whole account today', hint: (l, g) => `A red message when the account is down more than ${l}% since the start of the day, a green one when it is up more than ${g}%. The button closes every position, after you confirm.` },
]
const pctText = (v) => String(Number((v * 100).toFixed(3)))

function PctInput({ id, label, value, busy, onSave }) {
  const [text, setText] = useState(pctText(value))
  useEffect(() => { setText(pctText(value)) }, [value])
  const save = () => {
    const n = Number(String(text).replace(',', '.'))
    if (!Number.isFinite(n) || n < 0.01 || n > 50) { setText(pctText(value)); return }
    if (Math.abs(n / 100 - value) > 1e-9) onSave(n / 100)
  }
  return (
    <label htmlFor={id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
      <span>{label}</span>
      <input id={id} type="number" step="0.05" min="0.01" max="50" value={text} disabled={busy} style={{ width: 72 }}
        onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      <span>%</span>
    </label>
  )
}

function ProfitAlerts({ moves, busy, onTelegram }) {
  const set = (patch) => onTelegram({ moves: patch })
  const choice = MOVE_CHOICES.find(c => c.value === moves.mode) || MOVE_CHOICES[0]
  const l = pctText(moves.lossPct); const g = pctText(moves.gainPct)
  return (
    <div style={{ margin: '4px 0 12px' }}>
      <label className="check">
        <input type="checkbox" checked={moves.on} disabled={busy} onChange={(e) => set({ on: e.target.checked })} />
        <span>Profit alerts with a Close button</span>
      </label>
      {moves.on && (
        <>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', margin: '6px 0' }}>
            <label htmlFor="moves-mode" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <span>Alert when</span>
              <select id="moves-mode" value={moves.mode} disabled={busy} onChange={(e) => set({ mode: e.target.value })}>
                {MOVE_CHOICES.map(c => <option key={c.value} value={c.value}>{c.name}</option>)}
              </select>
            </label>
            <PctInput id="moves-loss" label="Red below −" value={moves.lossPct} busy={busy} onSave={(v) => set({ lossPct: v })} />
            {moves.mode !== 'recover' && <PctInput id="moves-gain" label="Green above +" value={moves.gainPct} busy={busy} onSave={(v) => set({ gainPct: v })} />}
          </div>
          <p className="group__hint">
            {choice.hint(l, g)} Each message comes once when the line is crossed, before fees, and has a button that closes {moves.mode === 'account' ? 'everything' : 'that position'} (real-money positions too).
            {moves.active ? '' : ' Turn on the Telegram messages above to receive them.'}
            {moves.last ? ` Last one ${dateTime(moves.last.at)}.` : ''}
          </p>
        </>
      )}
    </div>
  )
}

export function TelegramAlerts({ telegram, busy, onTelegram, onTelegramConnect, onTelegramTest }) {
  if (!telegram) return null
  if (!telegram.hasToken) {
    return (
      <>
        <h3 className="group__title">Telegram alerts</h3>
        <p className="group__hint">
          Get the same alerts as messages in Telegram. In Telegram, open @BotFather, send /newbot and follow the steps.
          Add the token it gives you to your .env file and restart, then come back here to connect.
        </p>
        <pre className="snippet">{'TELEGRAM_BOT_TOKEN=123456789:AAH...'}</pre>
      </>
    )
  }
  if (!telegram.configured) {
    return (
      <>
        <h3 className="group__title">Telegram alerts</h3>
        <p className="group__hint">Almost done. Open your bot in Telegram and send it any message (for example /start). Then press Connect.</p>
        <button className="btn btn--small btn--solid" disabled={busy} onClick={onTelegramConnect}>Connect</button>
        {telegram.lastError && <p className="loss" role="alert" style={{ fontSize: 13, margin: '8px 0 0' }}>{telegram.lastError.message}</p>}
      </>
    )
  }
  return (
    <>
      <h3 className="group__title">Telegram alerts</h3>
      <label className="check">
        <input type="checkbox" checked={telegram.on} disabled={busy} onChange={(e) => onTelegram({ on: e.target.checked })} />
        <span>Message me in Telegram <span style={{ color: 'var(--ink-2)' }}>(chat {telegram.chatId})</span></span>
      </label>
      <AlertEvents name="Telegram" prefs={telegram} busy={busy} onChange={onTelegram} />
      <AlertFooter prefs={telegram} what="messages" grouping="Alerts a few seconds apart arrive in one message," />
      {telegram.moves && <ProfitAlerts moves={telegram.moves} busy={busy} onTelegram={onTelegram} />}
      {telegram.commands?.enabled && (
        <p className="group__hint">
          You can also control the bot from this chat: /list shows every asset, then /info BTC, /stop BTC, /stop_all, /mode and /settings. Send /help for the list.
          Messages from other chats are ignored.
        </p>
      )}
      {telegram.commands?.lastError && <p className="loss" role="alert" style={{ fontSize: 13, margin: '0 0 8px' }}>Commands are not working right now: {telegram.commands.lastError.message}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn--small" disabled={busy} onClick={onTelegramTest}>Send a test message</button>
        {!telegram.chatFromEnv && <button className="btn btn--small btn--quiet" disabled={busy} onClick={() => onTelegram({ chatId: null })}>Disconnect this chat</button>}
      </div>
    </>
  )
}

export function DailySummary({ daily, busy, onDaily, onDailyChannel, onDailyPreview, onDailySend }) {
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

export function EmailAlerts({ email, busy, onEmail, onTestEmail }) {
  if (!email) return null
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
