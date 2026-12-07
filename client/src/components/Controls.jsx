import { useEffect, useRef, useState } from 'react'

export function Segmented({ label, value, options, onChange }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Press and hold to confirm a risky action; also works with Space / Enter held down. */
export function HoldButton({ children, onConfirm, ms = 1200, disabled }) {
  const fill = useRef(null)
  const timer = useRef(null)
  const raf = useRef(null)

  const stop = () => {
    clearTimeout(timer.current)
    cancelAnimationFrame(raf.current)
    if (fill.current) { fill.current.style.transition = 'transform 0.2s'; fill.current.style.transform = 'scaleX(0)' }
  }
  const start = () => {
    if (disabled) return
    if (fill.current) { fill.current.style.transition = `transform ${ms}ms linear`; fill.current.style.transform = 'scaleX(1)' }
    timer.current = setTimeout(() => { stop(); onConfirm() }, ms)
  }
  useEffect(() => stop, [])

  return (
    <button
      type="button"
      className="hold"
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start() } }}
      onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') stop() }}
      onBlur={stop}
    >
      <span className="hold__fill" ref={fill} />
      <span className="hold__label">{children}</span>
    </button>
  )
}

export function Dialog({ open, onClose, title, children, actions, wide = false }) {
  const ref = useRef(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose} aria-labelledby="dlg-title" className={wide ? 'dialog--wide' : undefined}>
      <h2 id="dlg-title">{title}</h2>
      {children}
      <div className="dialog__actions">{actions}</div>
    </dialog>
  )
}

export function TokenDialog({ open, onSave, onClose }) {
  const [value, setValue] = useState('')
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Dashboard token"
      actions={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn--solid" onClick={() => { onSave(value.trim()); setValue('') }}>Save token</button>
        </>
      }
    >
      <p>Control actions are protected. Enter the value of DASHBOARD_TOKEN from your .env file. It stays in this browser only.</p>
      <input type="password" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Dashboard token" autoComplete="off" />
    </Dialog>
  )
}

export function Toast({ toast }) {
  if (!toast) return null
  return (
    <div className={`toast ${toast.error ? 'toast--error' : ''}`} role="status" aria-live="polite">
      {toast.text}
    </div>
  )
}
