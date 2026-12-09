import { useEffect, useState } from 'react'
import { waitingText } from '../waiting.js'

/** "Waiting for the list of assets from eToro…", with the seconds counted once it gets slow. */
export function WaitNote({ what, source, className = 'group__hint' }) {
  const [start] = useState(() => Date.now())
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  return (
    <p className={className} role="status">
      <span className="spinner" aria-hidden="true" /> {waitingText(what, source, (Date.now() - start) / 1000)}
    </p>
  )
}
