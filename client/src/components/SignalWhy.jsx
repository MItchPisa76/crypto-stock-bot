/**
 * The signal behind a stop or a sale, by name, with its note (what it did and with which values, for example
 * "trailing stop 1.00% from the price"). `signal` = its name, `note` = the note. Nothing without a signal.
 */
import { noteText } from '../format.js'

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
