/** Pure helpers of the rating row (tested in ../test). */
export const MAX_STARS = 5

/** The stars after a click on star `n`: the same star again clears them. */
export const starsAfterClick = (current, n) => (current === n ? 0 : n)

/** A short text of a rating, for titles and screen readers. */
export function ratingText(r) {
  if (!r) return 'Not rated'
  const parts = []
  if (r.favorite) parts.push('Favorite')
  if (r.stars) parts.push(`${r.stars} of ${MAX_STARS} stars`)
  if (r.note) parts.push(`why: ${r.note}`)
  return parts.join(', ') || 'Not rated'
}
