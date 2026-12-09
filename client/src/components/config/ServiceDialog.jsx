import { useState } from 'react'
import { Dialog } from '../Controls.jsx'
import { ServiceCard } from './ServiceCard.jsx'
import { KeysLock } from './KeysLock.jsx'

/**
 * The Settings dialog of one connection: its keys, Test connection, paper / real money switch and logins.
 * `services` has one entry, or several crypto exchanges to choose from ("Other crypto exchanges").
 */
export function ServiceDialog({ open, onClose, title, services, secrets, toast }) {
  const [pick, setPick] = useState(null)
  if (!open || !services?.length) return null
  const chosen = services.find((s) => s.id === pick) || services[0]
  const picker = services.length > 1 && (
    <select aria-label="Exchange" value={chosen.id} onChange={(e) => setPick(e.target.value)}>
      {services.map((s) => <option key={s.id} value={s.id}>{s.name}{s.fields.some((f) => f.set) ? ' (set)' : ''}</option>)}
    </select>
  )
  return (
    <Dialog open={open} onClose={onClose} title={title || `${chosen.name}: settings`} actions={<button className="btn" onClick={onClose}>Close</button>}>
      <div className="cfg">
        {secrets.data?.demo && <p className="cfg__warning" role="note">Demo mode: values are kept in memory only, nothing is written to disk and tests make no real connection.</p>}
        <KeysLock data={secrets.data} toast={toast} load={secrets.load} />
        <ServiceCard {...secrets.cardProps(services.length > 1 ? { ...chosen, name: 'Crypto exchanges' } : chosen)} picker={picker} />
        <p className="group__hint">Saved values are never shown again: you see where each one comes from and its last 4 characters. Values saved here beat the same names in .env.</p>
      </div>
    </Dialog>
  )
}
