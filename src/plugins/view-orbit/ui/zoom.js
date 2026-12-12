// Zoom and pan of the Orbit chart: the part of the 600 x 600 drawing that is shown (the SVG viewBox).
// Pure functions, so the + / − / Fit buttons, the mouse wheel and dragging all share the same rules.

export const SIZE = 600         // the drawing is 600 x 600, centred on 300, 300
export const MAX_ZOOM = 6       // closest view: a sixth of the drawing
export const STEP = 1.5         // one click on + or −

export const FULL = { x: 0, y: 0, size: SIZE }

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/** Keep the shown square inside the drawing and its size between the closest view and the whole drawing. */
export function clampView(v) {
  const size = clamp(Number(v?.size) || SIZE, SIZE / MAX_ZOOM, SIZE)
  return { x: clamp(Number(v?.x) || 0, 0, SIZE - size), y: clamp(Number(v?.y) || 0, 0, SIZE - size), size }
}

/** Zoom by `factor` (> 1 = closer) keeping the drawing point (px, py) where it is; the centre when not given. */
export function zoomAt(view, factor, px, py) {
  const v = clampView(view)
  const size = clamp(v.size / factor, SIZE / MAX_ZOOM, SIZE)
  const cx = px ?? v.x + v.size / 2
  const cy = py ?? v.y + v.size / 2
  const k = size / v.size
  return clampView({ x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k, size })
}

/** Move the shown square by (dx, dy) drawing units. */
export function panView(view, dx, dy) {
  const v = clampView(view)
  return clampView({ ...v, x: v.x + dx, y: v.y + dy })
}

export const zoomOf = (view) => SIZE / clampView(view).size
export const isZoomed = (view) => zoomOf(view) > 1.001
export const viewBoxOf = (view) => { const v = clampView(view); return `${v.x} ${v.y} ${v.size} ${v.size}` }
export const zoomText = (view) => `${Math.round(zoomOf(view) * 10) / 10}×`

/** A mouse position (client pixels) as a drawing point, given the SVG's box on screen and the shown square. */
export function toDrawing(rect, clientX, clientY, view) {
  const v = clampView(view)
  const w = rect.width || 1
  return { x: v.x + ((clientX - rect.left) / w) * v.size, y: v.y + ((clientY - rect.top) / w) * v.size }
}
