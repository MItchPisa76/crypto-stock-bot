/**
 * The signal behind a stop or a sale, by name, with its note (what it did and with which values, for example
 * "trailing stop 1.00% from the price"). `signal` = its name, `note` = the note. Nothing without a signal.
 */
const firstUpper = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)

/** The note without the signal's name in front ("profit covers the fees: trailing stop 1%" -> "Trailing stop 1%"). */
export function noteText(signal, note) {
  if (!note || note === signal) return null
  const head = `${String(signal).toLowerCase()}: `
  return firstUpper(note.toLowerCase().startsWith(head) ? note.slice(head.length) : note)
}

export default function SignalWhy({ signal, note, inline = false }) {
  if (!signal) return null
  const text = noteText(signal, note)
  return (
    <>
      {' '}<span className="chip chip--signal" title={text || undefined}>{signal}</span>
      {text && (inline ? <> {text}</> : <div className="cell__sub">{text}</div>)}
    </>
  )
}
