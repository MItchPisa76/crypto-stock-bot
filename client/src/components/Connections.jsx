import { useState } from 'react'
import { clock, localTime, splitId } from '../format.js'
import { keysRecap, serviceForConnection, servicesWithoutRow } from '../connectionSettings.js'
import { useSecrets } from './config/useSecrets.js'
import { ServiceDialog } from './config/ServiceDialog.jsx'
import { KeysLock } from './config/KeysLock.jsx'

export const STATE_TEXT = {
  ok: 'Connected',
  closed: 'Market closed',
  slow: 'No answer lately',
  down: 'Not connected',
  stopped: 'Bot stopped',
  demo: 'Demo data',
  off: 'Off',
}
/** Exact time of the last answer: 14:32:05 today, or Dec 5, 14:32:05 on another day. */
const exactTime = (ts) => {
  const d = new Date(ts)
  const time = localTime(ts, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`
}

/** When a closed market opens next, in your time: 3:30 PM today, Tomorrow 3:30 PM, or Mon 3:30 PM. */
export const opensAt = (ts) => {
  const d = new Date(ts)
  const time = localTime(ts, { hour: '2-digit', minute: '2-digit' })
  const day = new Date(); day.setHours(0, 0, 0, 0)
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - day) / 86_400_000)
  if (days <= 0) return `today at ${time}`
  if (days === 1) return `tomorrow at ${time}`
  return `${d.toLocaleDateString([], days < 7 ? { weekday: 'long' } : { weekday: 'short', month: 'short', day: 'numeric' })} at ${time}`
}

export const STATE_DOT = { ok: 'dot--on', closed: 'dot--idle', demo: 'dot--on', slow: 'dot--warn', down: 'dot--off', stopped: 'dot--idle', off: 'dot--idle' }

const GROUPS = [
  { id: 'market', title: 'Market data', hint: 'Where the bot gets prices. Each server is checked on every update.' },
  { id: 'orders', title: 'Real-money orders', hint: 'Exchanges that place real orders for assets switched to real money.' },
  { id: 'alerts', title: 'Alerts', hint: 'Where the bot sends its emails and messages.' },
]

const ago = (now, ts) => {
  if (!ts) return null
  const s = Math.max(0, Math.round((now - ts) / 1000))
  return s < 2 ? 'just now' : s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : `at ${clock(ts)}`
}

function Check({ c }) {
  if (!c) return null
  if (c.ok) return c.ms === null ? null : <span className="conn__check">Answered in {c.ms} ms</span>
  return <span className="conn__check loss">Check failed</span>
}

/** Who saves the keys: "Settings" opens the service's keys, test and paper / real switch in a dialog. */
function SettingsButton({ label, onOpen }) {
  return <button type="button" className="btn btn--small" onClick={onOpen} aria-label={`Settings: ${label}`}>Settings</button>
}

/** Services nobody uses yet (no asset, channel or key in use): one row each, the crypto exchanges in one row. */
function NotInUse({ list, onOpen }) {
  if (!list.length) return null
  const crypto = list.filter((s) => s.group === 'crypto')
  const rows = [
    ...list.filter((s) => s.group !== 'crypto').map((s) => ({ key: s.id, name: s.name, about: s.about, recap: keysRecap(s), services: [s] })),
    ...(crypto.length ? [{ key: 'crypto', name: 'Other crypto exchanges', about: `${crypto.length} more exchanges: prices are public, keys are needed only for real money.`, recap: crypto.some((s) => s.fields.some((f) => f.set)) ? `Keys set on ${crypto.filter((s) => s.fields.some((f) => f.set)).map((s) => s.name).join(', ')}` : null, services: crypto }] : []),
  ]
  return (
    <section className="conns__group">
      <h3 className="group__title">Not in use yet</h3>
      <ul className="conn__list">
        {rows.map((r) => (
          <li key={r.key} className="conn conn--off">
            <span className="dot dot--idle" aria-hidden="true" />
            <div className="conn__main">
              <div className="conn__title"><strong>{r.name}</strong></div>
              {r.about && <div className="conn__how">{r.about}</div>}
            </div>
            <div className="conn__side">
              {r.recap && <span className="conn__check">{r.recap}</span>}
              <SettingsButton label={r.name} onOpen={() => onOpen(r.services, r.key === 'crypto' ? 'Crypto exchanges: settings' : null)} />
            </div>
          </li>
        ))}
      </ul>
      <p className="group__hint">Platforms and services the bot does not use now. Add their keys here before you add an asset or switch them on.</p>
    </section>
  )
}

export default function Connections({ connections, now, busy, onCheck, onToast }) {
  const toast = (text, isError) => onToast?.({ text, error: !!isError })
  const secrets = useSecrets(toast)
  const [open, setOpen] = useState(null) // { services, title } of the Settings dialog
  if (!connections) return null
  const { services } = connections
  const all = secrets.data?.services || []
  const openFor = (list, title = null) => setOpen({ services: list, title })
  return (
    <div className="conns">
      {/* after each start the real-money keys are locked: unlock them here (the other saved keys are already in use) */}
      <KeysLock data={secrets.data} toast={toast} load={secrets.load} />
      {secrets.error && <p className="group__hint">Settings are not available from this browser: {secrets.error}</p>}
      <div className="conns__head">
        <p className="group__hint" style={{ margin: 0 }}>
          {connections.overall === 'stopped' ? 'The bot is stopped, so it is not fetching prices. Check now still tests each server.'
            : connections.problems ? `${connections.problems} ${connections.problems === 1 ? 'connection has' : 'connections have'} a problem. The bot keeps retrying on its own.`
              : 'Everything the bot needs is answering.'}
          {connections.checkedAt ? ` Last check ${ago(now, connections.checkedAt)}.` : ''}
        </p>
        <button className="btn btn--small" disabled={busy} onClick={onCheck}>{busy ? 'Checking…' : 'Check now'}</button>
      </div>
      {GROUPS.map((g) => {
        const list = services.filter((s) => s.group === g.id)
        if (!list.length) return null
        return (
          <section key={g.id} className="conns__group">
            <h3 className="group__title">{g.title}</h3>
            <ul className="conn__list">
              {list.map((s) => (
                <li key={s.id} className={`conn conn--${s.state}`}>
                  <span className={`dot ${STATE_DOT[s.state] || ''}`} aria-hidden="true" />
                  <div className="conn__main">
                    <div className="conn__title"><strong>{s.name}</strong><span>{s.what}</span></div>
                    <div className="conn__how">{s.how}</div>
                    {s.source && <div className="conn__how" title={s.source.note}><strong>{s.source.text}.</strong> {s.source.note}</div>}
                    {s.assets.length > 0 && (
                      <div className="conn__assets">
                        {s.assets.map((a) => (
                          <span key={a.id} className="chip" title={a.error || STATE_TEXT[a.state]}>
                            <span className={`dot ${STATE_DOT[a.state] || ''}`} aria-hidden="true" />{splitId(a.id).symbol}
                          </span>
                        ))}
                      </div>
                    )}
                    {s.state === 'closed' && (
                      <div className="conn__how">
                        {s.nextOpen ? `The connection works. The regular session is closed and opens ${opensAt(s.nextOpen)} (your time). ` : 'The connection works. The regular session is closed. '}
                        The bot trades regular hours only, not pre-market, after-hours or overnight, even when Alpaca shows those as open.
                      </div>
                    )}
                    {s.error && <div className="conn__error loss" title={s.detail || undefined}>{s.error}</div>}
                    {s.check && !s.check.ok && s.check.reason !== s.error && (
                      <div className="conn__error loss" title={s.check.error || undefined}>Check now: {s.check.reason}</div>
                    )}
                  </div>
                  <div className="conn__side">
                    <span className="conn__state">{s.stateText || STATE_TEXT[s.state] || s.state}</span>
                    {s.lastAt && (g.id === 'market'
                      ? <span className="conn__check" title={`Last answer ${ago(now, s.lastAt)}`}>{s.state === 'closed' ? 'Last checked' : 'Last update'} {exactTime(s.lastAt)}</span>
                      : <span className="conn__check">{g.id === 'alerts' ? 'Last sent' : 'Last answer'} {ago(now, s.lastAt)}</span>)}
                    <Check c={s.check} />
                    {serviceForConnection(s.id, all) && <SettingsButton label={s.name} onOpen={() => openFor([serviceForConnection(s.id, all)])} />}
                  </div>
                </li>
              ))}
            </ul>
            {g.hint && <p className="group__hint">{g.hint}</p>}
          </section>
        )
      })}
      <NotInUse list={servicesWithoutRow(all, services)} onOpen={openFor} />
      <ServiceDialog
        key={open ? open.services.map((s) => s.id).join() : 'closed'}
        open={!!open}
        onClose={() => setOpen(null)}
        title={open?.title}
        // the dialog shows the latest values after each save (the list is loaded again)
        services={open ? open.services.map((s) => all.find((x) => x.id === s.id) || s) : []}
        secrets={secrets}
        toast={toast}
      />
    </div>
  )
}
