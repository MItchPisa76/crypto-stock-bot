/**
 * One animation over the center chart, for an event of events.js whose `animate` is set (a signal changed what a
 * position does). `mode` = funny | palese | simple (off draws nothing). Calls onDone when it has played.
 */
import { useEffect } from 'react'
import { splitId } from '../../../../client/src/format.js'

export const DURATION = { funny: 3200, palese: 3500, simple: 2200 }

// the funny version of each event: an emoji and a line
const FUNNY = {
  opened: { icon: '🪄', line: (n) => `Abracadabra! ${n} turns into a position` },
  trailing: { icon: '🛡️', line: (n) => `Shields up! ${n} has a trailing stop` },
  stop: { icon: '🧲', line: (n) => `The magnet pulls ${n}'s stop up` },
  closed: { icon: '💨', line: (n) => `Poof! ${n} is sold` },
}
const CLEAR = { opened: 'Position opened', trailing: 'Trailing stop on', stop: 'Stop moved by a signal', closed: 'Position closed' }

export default function Magic({ event, mode, onDone }) {
  useEffect(() => {
    const t = setTimeout(() => onDone?.(event.key), DURATION[mode] || 2000)
    return () => clearTimeout(t)
  }, [event.key, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!DURATION[mode]) return null
  const name = splitId(event.id).symbol || event.id

  if (mode === 'funny') {
    const f = FUNNY[event.kind] || { icon: '✨', line: () => event.text }
    return (
      <div className={`magic magic--funny magic--${event.kind}`} role="status">
        <div className="magic__scene" aria-hidden="true">
          <span className="magic__wand">{f.icon}</span>
          {event.kind === 'opened' && <span className="magic__card">{name}</span>}
          {event.kind === 'opened' && <span className="magic__pos">Position</span>}
          {Array.from({ length: 8 }, (_, i) => <span key={i} className="magic__spark" style={{ '--i': i }}>✨</span>)}
        </div>
        <p className="magic__line">{f.line(name)}</p>
      </div>
    )
  }
  if (mode === 'palese') {
    return (
      <div className={`magic magic--palese tone--${event.tone}`} role="status">
        <strong className="magic__big">{name}</strong>
        <span className="magic__what">{CLEAR[event.kind] || event.text}</span>
        <span className="magic__detail">{event.text}</span>
      </div>
    )
  }
  return <div className={`magic magic--simple tone--${event.tone}`} role="status">{event.text}</div>
}
