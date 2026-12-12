/**
 * The orbit preview in the Open a position form: only the chosen asset, its buy price as the middle ring and the
 * stop-loss, trailing stop, take-profit, fees covered and liquidation at their real distances (preview.js).
 * Redrawn on every change of the form.
 */
import { pct, priceIn, splitId } from '../../../../client/src/format.js'
import { PREVIEW, previewLevels, previewRadii } from './preview.js'
import './orbit.css'

const RING_CLASS = { target: 'orbit__ring--target', fees: 'orbit__ring--fees', stop: 'orbit__ring--stop', trail: 'orbit__ring--stop', liq: 'orbit__ring--stop' }

export default function OpenPreview({ draft }) {
  const rings = previewRadii(previewLevels(draft))
  const name = splitId(draft.assetId).symbol
  const h = PREVIEW.half
  return (
    <div className="orbitprev">
      <svg className="orbitprev__svg" viewBox={`${-h} ${-h} ${2 * h} ${2 * h}`} role="img" aria-label={`Orbit preview of ${name}: ${rings.map((l) => `${l.label} ${priceIn(l.price, draft.assetId)}`).join(', ')}`}>
        {rings.map((l) => (
          <circle key={l.key} r={l.r} className={`orbit__ring ${RING_CLASS[l.key]} ${l.active ? 'orbitprev__ring--active' : ''} ${l.key === 'liq' ? 'orbitprev__ring--liq' : ''}`} />
        ))}
        <circle r={PREVIEW.buy} className="orbit__ring" />
        <g className="orbitprev__spin">
          <circle cx={PREVIEW.buy} cy="0" r="9" className="orbitprev__planet" />
        </g>
        <text y="4" textAnchor="middle" className="orbitprev__name">{name}</text>
      </svg>
      <ul className="orbitprev__list">
        {rings.slice().sort((a, b) => b.r - a.r).map((l) => (
          <li key={l.key} className={`orbitprev__item orbitprev__item--${l.side}${l.active ? ' orbitprev__item--active' : ''}`}>
            <span>{l.label}{l.active ? ' · sells here first' : ''}{l.far ? ' (farther than drawn)' : ''}</span>
            <span>{priceIn(l.price, draft.assetId)} ({pct(l.pct * 100, 2, true)})</span>
          </li>
        ))}
        <li className="orbitprev__item"><span>Price now{draft.short ? ' (sell short)' : ' (buy)'}</span><span>{priceIn(draft.price, draft.assetId)}</span></li>
      </ul>
      <p className="orbitprev__note">The middle ring is the price now. Inside: the stops (the bold one sells first; a trailing stop then follows the price). Outside: fees covered and the take-profit. Real distances, redrawn as you change the form.</p>
    </div>
  )
}
