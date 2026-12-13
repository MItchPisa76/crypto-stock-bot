/**
 * The orbit preview in the Open a position form: only the chosen asset and four fixed rings, like the Orbit view
 * (preview.js): its price when the form got it (the middle ring), the stop-loss, fees covered and the take-profit,
 * redrawn with every change of the form. The trailing stop and the liquidation are listed under it. The planet is the live price: it moves in and out with the live updates while the form is open.
 * Where the asset can be sold short (trade-cfd) or is a CFD, the action is shown: Buy (long) or Sell (short).
 * Redrawn on every change of the form. The planet leaves a tail of the live price since the form opened
 * (or since the asset or the direction was changed).
 */
import { useRef } from 'react'
import { pct, priceIn, splitId } from '../../../../client/src/format.js'
import { PREVIEW, livePlace, previewLevels, previewRadii, previewTail, ringLevels } from './preview.js'
import { tailScale, trailPieces } from './orbit.js'
import './orbit.css'
import { usePluginColors } from '../../../../client/src/usePluginColors.js'
import { COLORS } from './colors.js'

const RING_CLASS = { target: 'orbit__ring--target', fees: 'orbit__ring--fees', stop: 'orbit__ring--stop' }

export default function OpenPreview({ draft }) {
  const all = previewLevels(draft) // every level, for the list
  const levels = ringLevels(all) // the ones drawn as rings: they also set the scale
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
          <g key={l.key}>
            <circle r={l.r} className={`orbit__ring ${RING_CLASS[l.key]}`} />
            <text y={-l.r - 4} className={`orbit__ringlabel orbit__ringlabel--${l.key}`}>{priceIn(l.price, draft.assetId)}</text>
          </g>
        ))}
        <circle r={PREVIEW.buy} className="orbit__ring" />
        <text y={-PREVIEW.buy - 4} className="orbit__ringlabel">{priceIn(draft.price, draft.assetId)}</text>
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
        {all.slice().sort((a, b) => b.pct * (draft.short ? -1 : 1) - a.pct * (draft.short ? -1 : 1)).map((l) => (
          <li key={l.key} className={`orbitprev__item orbitprev__item--${l.side}${l.active ? ' orbitprev__item--active' : ''}`}>
            <span>{l.label}{l.active ? ' · sells here first' : ''}{RING_CLASS[l.key] ? '' : ' (not drawn)'}</span>
            <span>{priceIn(l.price, draft.assetId)} ({pct(l.pct * 100, 2, true)})</span>
          </li>
        ))}
        <li className="orbitprev__item"><span>Start price, the middle ring{draft.short ? ' (sell short)' : ' (buy)'}</span><span>{priceIn(draft.price, draft.assetId)}</span></li>
        {live && (
          <li className={`orbitprev__item${live.gain === true ? ' orbitprev__item--gain' : live.gain === false ? ' orbitprev__item--loss' : ''}`}>
            <span>Live price (the planet)</span>
            <span>{priceIn(draft.livePrice, draft.assetId)} ({pct(live.pct * 100, 2, true)})</span>
          </li>
        )}
      </ul>
      <p className="orbitprev__note">The middle ring is the price when the form opened; the planet is the live price and leaves a tail of its moves since then (out = the trade would gain). Inside: the stop-loss. Outside: fees covered and the take-profit. The four rings are always at the same places; their prices are on them and in this list, redrawn as the form and the price change.</p>
    </div>
  )
}
