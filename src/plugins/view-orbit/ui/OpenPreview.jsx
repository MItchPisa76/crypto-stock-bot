/**
 * The orbit preview in the Open a position form: only the chosen asset, its price when the form got it as the
 * middle ring and the stop-loss, trailing stop, take-profit, fees covered and liquidation at their real distances
 * (preview.js). The planet is the live price: it moves in and out with the live updates while the form is open.
 * Where the asset can be sold short (trade-cfd) or is a CFD, the action is shown: Buy (long) or Sell (short).
 * Redrawn on every change of the form. The planet leaves a tail of the live price since the form opened
 * (or since the asset or the direction was changed).
 */
import { useRef } from 'react'
import { pct, priceIn, splitId } from '../../../../client/src/format.js'
import { PREVIEW, livePlace, previewLevels, previewRadii, previewTail } from './preview.js'
import { tailScale, trailPieces } from './orbit.js'
import './orbit.css'
import { usePluginColors } from '../../../../client/src/usePluginColors.js'
import { COLORS } from './colors.js'

const RING_CLASS = { target: 'orbit__ring--target', fees: 'orbit__ring--fees', stop: 'orbit__ring--stop', trail: 'orbit__ring--stop', liq: 'orbit__ring--stop' }

export default function OpenPreview({ draft }) {
  const levels = previewLevels(draft)
  const rings = previewRadii(levels)
  const name = splitId(draft.assetId).symbol
  const h = PREVIEW.half
  const live = livePlace(draft, levels)
  const r = live ? live.r : PREVIEW.buy
  const tone = live?.gain === true ? 'orbitprev__planet--gain' : live?.gain === false ? 'orbitprev__planet--loss' : ''
  const showAction = draft.canShort || name.startsWith('cfd:')
  // the live prices since the form opened for this asset and direction (a new choice starts again)
  const seen = useRef({ key: '', since: 0, list: [] })
  const now = Date.now()
  const key = `${draft.assetId}|${draft.short ? 's' : 'l'}`
  if (seen.current.key !== key) seen.current = { key, since: now, list: [] }
  const lastSeen = seen.current.list[seen.current.list.length - 1]
  if (draft.livePrice > 0 && (!lastSeen || lastSeen.price !== draft.livePrice)) seen.current.list.push({ t: now, price: draft.livePrice })
  const tail = previewTail([...seen.current.list, ...(draft.livePrice > 0 ? [{ t: now, price: draft.livePrice }] : [])], { now, since: seen.current.since, draft, levels, tailScale })
  const colors = usePluginColors('view-orbit', COLORS)
  return (
    <div className="orbitprev" style={colors}>
      {showAction && (
        <p className={`orbitprev__action orbitprev__action--${draft.short ? 'sell' : 'buy'}`}>
          {draft.short ? 'Sell (short): gains when the price falls' : 'Buy (long): gains when the price rises'}
        </p>
      )}
      <svg className="orbitprev__svg" viewBox={`${-h} ${-h} ${2 * h} ${2 * h}`} role="img" aria-label={`Orbit preview of ${name}: ${rings.map((l) => `${l.label} ${priceIn(l.price, draft.assetId)}`).join(', ')}`}>
        {rings.map((l) => (
          <circle key={l.key} r={l.r} className={`orbit__ring ${RING_CLASS[l.key]} ${l.active ? 'orbitprev__ring--active' : ''} ${l.key === 'liq' ? 'orbitprev__ring--liq' : ''}`} />
        ))}
        <circle r={PREVIEW.buy} className="orbit__ring" />
        <g className="orbitprev__spin">
          <g className={`orbit__trail ${live?.gain === true ? 'orbit__trail--gain' : live?.gain === false ? 'orbit__trail--loss' : ''}`} pointerEvents="none">
            {trailPieces(tail).map((piece, k) => <path key={k} d={piece.d} style={{ opacity: piece.opacity }} />)}
          </g>
          <line x1={PREVIEW.buy} y1="0" x2={r} y2="0" className="orbitprev__move" />
          <circle cx={r} cy="0" r="9" className={`orbitprev__planet ${tone}`}><title>{`Live price ${priceIn(draft.livePrice || draft.price, draft.assetId)}`}</title></circle>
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
        <li className="orbitprev__item"><span>Form price{draft.short ? ' (sell short)' : ' (buy)'}</span><span>{priceIn(draft.price, draft.assetId)}</span></li>
        {live && (
          <li className={`orbitprev__item${live.gain === true ? ' orbitprev__item--gain' : live.gain === false ? ' orbitprev__item--loss' : ''}`}>
            <span>Live price (the planet)</span>
            <span>{priceIn(draft.livePrice, draft.assetId)} ({pct(live.pct * 100, 2, true)})</span>
          </li>
        )}
      </ul>
      <p className="orbitprev__note">The middle ring is the price the form uses; the planet is the live price and moves with it (out = the trade would gain). Inside: the stops (the bold one sells first; a trailing stop then follows the price). Outside: fees covered and the take-profit. Real distances, redrawn as you change the form.</p>
    </div>
  )
}
