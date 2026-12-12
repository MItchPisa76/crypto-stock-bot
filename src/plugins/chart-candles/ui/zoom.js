// The candle chart's price scale (y axis): what it fits, and the zoom / pan the user adds on top.
// Pure functions, so they are tested without a browser (test/zoom.test.js).

/** How far the user can zoom: 0.5 = twice the fitted range shown, 40 = 1/40 of it. */
export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 40

/** No zoom and no pan: the fitted range as it is. */
export const NO_ZOOM = Object.freeze({ zoom: 1, shift: 0 })

/**
 * The lowest and highest of some prices with 8 % room above and below.
 * A flat series (all the same price) gets a band of 0.1 % of the price, so it is not a single line.
 */
export function fitRange(values) {
  const vals = values.filter((v) => Number.isFinite(v))
  if (!vals.length) return null
  let min = Math.min(...vals)
  let max = Math.max(...vals)
  if (max - min <= 0) {
    const half = Math.abs(max) * 0.0005 || 0.5
    min -= half
    max += half
  }
  const pad = (max - min) * 0.08
  return { min: min - pad, max: max + pad }
}

/**
 * The prices the scale is fitted to.
 * auto zoom on: the candles only (highs and lows, or the closes when candles are off), so a coin at 40 000 that
 *   moves 50 still fills the chart; the stop, target, bands and lines may then go past the edge.
 * auto zoom off: everything that is drawn, as before (the candles, the tools' lines and the position's levels).
 */
export function scaleValues({ data, useHighLow, extras = [], autoZoom }) {
  const vals = []
  for (const d of data) {
    vals.push(d.price)
    if (useHighLow) {
      if (d.high != null) vals.push(d.high)
      if (d.low != null) vals.push(d.low)
    }
  }
  return autoZoom ? vals : vals.concat(extras)
}

const clampZoom = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))

/**
 * The range shown: the fitted range zoomed around its middle, then moved by `shift` (in parts of the fitted range,
 * + = up to higher prices).
 */
export function viewRange(fit, view = NO_ZOOM) {
  if (!fit) return null
  const span = fit.max - fit.min
  const zoom = clampZoom(view.zoom || 1)
  const mid = (fit.max + fit.min) / 2 + (view.shift || 0) * span
  const half = span / zoom / 2
  return { min: mid - half, max: mid + half }
}

/** Zoom in (factor > 1) or out (factor < 1), keeping the middle of the view where it is. */
export function zoomBy(view, factor) {
  const zoom = clampZoom((view.zoom || 1) * factor)
  return { zoom, shift: view.shift || 0 }
}

/** Move the view up (+) or down (-) by a part of what is shown now (0.1 = a tenth of the chart's height). */
export function panBy(view, part) {
  const zoom = clampZoom(view.zoom || 1)
  return { zoom, shift: (view.shift || 0) + part / zoom }
}

/** True when the user changed nothing. */
export const isFitted = (view) => clampZoom(view.zoom || 1) === 1 && !(view.shift || 0)

/** 'above' / 'below' when a price is outside the range shown, else null. */
export function offScale(v, range) {
  if (v > range.max) return 'above'
  if (v < range.min) return 'below'
  return null
}
