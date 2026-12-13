// Zoom and pan of the Orbit chart: the part of the drawing that is shown (the SVG viewBox).
// Pure functions, so the + / − / Fit buttons, the mouse wheel and dragging all share the same rules.
//
// The orbit itself is drawn in a 600 x 600 square centred on 300, 300. It is shown in a wider frame (ASPECT,
// width : height), so it fills the width of its panel, with room on both sides; a zoomed view keeps that shape:
// a rectangle, not a square. A view is { x, y, size }: its top-left corner and its width (height = size / ASPECT).

export const SIZE = 600         // the orbit's square, centred on 300, 300
export const ASPECT = 5 / 3     // the frame and every zoomed view: width / height
export const MAX_ZOOM = 6       // closest view: a sixth of the frame's width
export const STEP = 1.5         // one click on + or −

/** The whole frame: as high as the orbit, wider on both sides. */
export const FRAME = { x: (SIZE - SIZE * ASPECT) / 2, y: 0, width: SIZE * ASPECT, height: SIZE }
export const FULL = { x: FRAME.x, y: FRAME.y, size: FRAME.width }

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const heightOf = (size) => size / ASPECT

/** Keep the shown rectangle inside the frame and its width between the closest view and the whole frame. */
export function clampView(v) {
  const size = clamp(Number(v?.size) || FRAME.width, FRAME.width / MAX_ZOOM, FRAME.width)
  const x = clamp(Number.isFinite(Number(v?.x)) ? Number(v.x) : FRAME.x, FRAME.x, FRAME.x + FRAME.width - size)
  const y = clamp(Number(v?.y) || 0, FRAME.y, FRAME.y + FRAME.height - heightOf(size))
  return { x, y, size }
}

/** Zoom by `factor` (> 1 = closer) keeping the drawing point (px, py) where it is; the centre when not given. */
export function zoomAt(view, factor, px, py) {
  const v = clampView(view)
  const size = clamp(v.size / factor, FRAME.width / MAX_ZOOM, FRAME.width)
  const cx = px ?? v.x + v.size / 2
  const cy = py ?? v.y + heightOf(v.size) / 2
  const k = size / v.size
  return clampView({ x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k, size })
}

/** Move the shown rectangle by (dx, dy) drawing units. */
export function panView(view, dx, dy) {
  const v = clampView(view)
  return clampView({ ...v, x: v.x + dx, y: v.y + dy })
}

export const zoomOf = (view) => FRAME.width / clampView(view).size
export const isZoomed = (view) => zoomOf(view) > 1.001
export const viewBoxOf = (view) => { const v = clampView(view); return `${v.x} ${v.y} ${v.size} ${heightOf(v.size)}` }
export const zoomText = (view) => `${Math.round(zoomOf(view) * 10) / 10}×`

// Zoomed in, the orbits widen into ellipses to use the wide frame: the drawing's x distances from the centre are
// multiplied by stretchOf(view), from 1 (round, whole frame) to ASPECT (the outer orbit as wide as the frame) at 2×.
const CENTRE = SIZE / 2
export const stretchOf = (view) => 1 + (ASPECT - 1) * clamp(zoomOf(view) - 1, 0, 1)

/**
 * zoomAt for the wheel: the thing under the mouse stays under it although the orbits widen as the view changes.
 * (px, py) is the drawing point under the mouse in `view`; once stretched more it sits further out, so the new
 * view moves with it.
 */
export function zoomKeeping(view, factor, px, py) {
  const next = zoomAt(view, factor, px, py)
  const moved = (px - CENTRE) * (stretchOf(next) / stretchOf(view) - 1)
  return panView(next, moved, 0)
}

/**
 * Screen pixels per drawing unit. The SVG fills its box and crops what does not fit (preserveAspectRatio slice,
 * centred): the larger of the two scales wins.
 */
export function pxPerUnit(rect, view) {
  const v = clampView(view)
  const { w, h } = boxOf(rect)
  return Math.max(w / v.size, h / heightOf(v.size))
}

// the box's size; a box given without a height has the frame's shape
const boxOf = (rect) => { const w = rect?.width || 1; return { w, h: rect?.height || w / ASPECT } }

/** A mouse position (client pixels) as a drawing point, given the SVG's box on screen and the shown rectangle. */
export function toDrawing(rect, clientX, clientY, view) {
  const v = clampView(view)
  const s = pxPerUnit(rect, v)
  // the cropped part is split evenly on both sides (centred)
  const { w, h } = boxOf(rect)
  const offX = (w - v.size * s) / 2
  const offY = (h - heightOf(v.size) * s) / 2
  return { x: v.x + (clientX - rect.left - offX) / s, y: v.y + (clientY - rect.top - offY) / s }
}
