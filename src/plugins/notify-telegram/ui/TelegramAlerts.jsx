import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { dateTime } from '../../../../client/src/format.js'
import { AlertEvents, AlertFooter, useAct } from '../../../../client/src/components/plugins/alertParts.jsx'

/**
 * Settings of the notify-telegram plugin (its dialog on the Plugins tab): how to set it up, Connect, on / off,
 * which alerts, the profit alerts with a Close button, a test message.
 */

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

export default function TelegramAlerts({ status, busy: appBusy, onToast }) {
  const telegram = status?.telegram
  const [working, act] = useAct(onToast)
  const busy = appBusy || working
  if (!telegram) return null
  const onTelegram = (patch) => act(patch.chatId === null ? 'Telegram chat disconnected' : patch.on === false ? 'Telegram alerts off' : patch.on ? 'Telegram alerts on' : null, () => api.post('/api/settings', { telegram: patch }))
  const onTelegramConnect = () => act(null, async () => { const r = await api.post('/api/telegram/connect'); onToast?.({ text: `Connected to ${r.name} in Telegram` }) })
  const onTelegramTest = () => act('Test message sent to Telegram', () => api.post('/api/telegram/test'))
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

