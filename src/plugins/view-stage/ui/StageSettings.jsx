/** The Stage's Settings dialog on the Plugins tab: the animation choice, with an example to watch. */
import { useState } from 'react'
import Magic from './Magic.jsx'
import { ANIMATIONS } from './prefs.js'
import { useAnimation } from './usePrefs.js'
import './stage.css'

const EXAMPLE = { key: 'example', kind: 'opened', id: 'demo:BTC/USDT', text: 'BTC/USDT: position opened', tone: 'gain', at: 0, animate: true }

export default function StageSettings() {
  const [animation, setAnimation] = useAnimation()
  const [run, setRun] = useState(0)
  return (
    <fieldset className="group">
      <legend>Animations when a signal changes a position</legend>
      <p className="group__hint">A buy that opens a position, a stop moved by a signal, a trailing stop that starts, a sale. Kept in this browser.</p>
      {ANIMATIONS.map((a) => (
        <label key={a.id} className="stage__choice">
          <input type="radio" name="stage-animation" checked={animation === a.id} onChange={() => setAnimation(a.id)} />
          <span><strong>{a.label}</strong> {a.hint}</span>
        </label>
      ))}
      <button type="button" className="btn btn--small" disabled={animation === 'off'} onClick={() => setRun((n) => n + 1)}>Show an example</button>
      <div className="stage__chart stage__example">
        {run > 0 && animation !== 'off' && <div className="stage__magic"><Magic key={`${run}-${animation}`} event={{ ...EXAMPLE, key: `example-${run}` }} mode={animation} onDone={() => setRun(0)} /></div>}
      </div>
    </fieldset>
  )
}
