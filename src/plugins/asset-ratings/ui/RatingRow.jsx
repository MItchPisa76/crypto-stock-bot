/**
 * One asset's rating under its row in the assets list (place 'asset-rating' in Watchlist.jsx): the favorite heart,
 * 1-5 stars (a click on the same star clears them) and "Why" for an optional note, saved with POST /api/asset-ratings.
 * The rating comes from the status (`status.ratings`), so every browser shows the same.
 */
import { useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { Dialog } from '../../../../client/src/components/Controls.jsx'
import { MAX_STARS, ratingText, starsAfterClick } from './stars.js'
import './ratings.css'

const MAX_NOTE = 200

export default function RatingRow({ assetId, status, onToast }) {
  const rating = status?.ratings?.[assetId] || null
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [note, setNote] = useState('')
  const stars = rating?.stars || 0

  const save = async (patch) => {
    setSaving(true)
    try { await api.post('/api/asset-ratings', { id: assetId, ...patch }) } catch (err) { onToast?.({ text: err.message, error: true }) } finally { setSaving(false) }
  }
  const openNote = () => { setNote(rating?.note || ''); setEditing(true) }

  return (
    <div className="rating" title={ratingText(rating)}>
      <button type="button" className={`rating__fav${rating?.favorite ? ' is-on' : ''}`} aria-pressed={!!rating?.favorite} disabled={saving}
        aria-label="Favorite" onClick={() => save({ favorite: !rating?.favorite })}>{rating?.favorite ? '♥' : '♡'}</button>
      <span className="rating__stars" role="group" aria-label="Stars">
        {Array.from({ length: MAX_STARS }, (_, i) => i + 1).map((n) => (
          <button key={n} type="button" className={`rating__star${n <= stars ? ' is-on' : ''}`} disabled={saving}
            aria-label={`${n} star${n > 1 ? 's' : ''}`} aria-pressed={n === stars} onClick={() => save({ stars: starsAfterClick(stars, n) })}>★</button>
        ))}
      </span>
      <button type="button" className="linklike rating__why" onClick={openNote}>{rating?.note ? 'Why' : 'Add why'}</button>
      {rating?.note && <span className="rating__note">{rating.note}</span>}
      <Dialog open={editing} onClose={() => setEditing(false)} title={`Why this rating? ${assetId.split(':').slice(1).join(':')}`}
        actions={<>
          <button type="button" className="btn btn--quiet" onClick={() => setEditing(false)}>Cancel</button>
          <button type="button" className="btn" disabled={saving} onClick={async () => { await save({ note }); setEditing(false) }}>Save</button>
        </>}>
        <label className="rating__label">
          A short note, for you (optional; empty removes it)
          <textarea rows={3} maxLength={MAX_NOTE} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="rating__count">{note.length} of {MAX_NOTE}</div>
      </Dialog>
    </div>
  )
}
