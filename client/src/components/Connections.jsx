import { clock, splitId } from '../format.js'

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
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`
}

/** When a closed market opens next, in your time: 3:30 PM today, Tomorrow 3:30 PM, or Mon 3:30 PM. */
export const opensAt = (ts) => {
  const d = new Date(ts)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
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

export default function Connections({ connections, now, busy, onCheck }) {
  if (!connections) return null
  const { services } = connections
  return (
    <div className="conns">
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
                  </div>
                </li>
              ))}
            </ul>
            {g.hint && <p className="group__hint">{g.hint}</p>}
          </section>
        )
      })}
    </div>
  )
}
