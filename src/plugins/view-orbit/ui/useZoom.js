import { useEffect, useRef } from 'react'
import { FULL, zoomInStep, zoomOutStep, zoomKeeping, panView, toDrawing, isZoomed, pxPerUnit } from './zoom.js'

const DRAG_PX = 4 // a move under this is still a click (on a planet or an asset)
const WHEEL_ON = '.orbit__planet, .orbit__idle' // the wheel zooms only over a position or an asset; elsewhere the page scrolls

/**
 * Zoom state of the Orbit chart and the mouse handling: the wheel over a position or an asset zooms there, a drag pans
 * while zoomed in, a double click fits the whole drawing. The view lives in memory only.
 * `state` = [view, setView]: the view's owner (the chart's own useState, or the store shared with the tools in
 * the chart switch row, toolState.js). Returns the view, the ref for the <svg>, its handlers and the button actions.
 */
export function useZoom([view, setView]) {
  const svg = useRef(null)
  const drag = useRef(null)
  const moved = useRef(false)
  const current = useRef(view)
  current.current = view

  // the wheel needs a non-passive listener to keep the page from scrolling while it zooms
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const onWheel = (e) => {
      if (!e.target.closest?.(WHEEL_ON)) return // not on a position or an asset: let the page scroll
      if (e.deltaY > 0 && !isZoomed(current.current)) return // nothing to zoom out of: let the page scroll
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2
      setView((v) => { const p = toDrawing(el.getBoundingClientRect(), e.clientX, e.clientY, v); return zoomKeeping(v, factor, p.x, p.y) })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (e) => {
    if (!isZoomed(view) || e.button !== 0) return
    e.preventDefault() // no text selection while dragging (a click still works)
    drag.current = { x: e.clientX, y: e.clientY, view }
    moved.current = false
  }
  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!moved.current && Math.hypot(dx, dy) < DRAG_PX) return
    moved.current = true
    const scale = 1 / pxPerUnit(svg.current?.getBoundingClientRect() || {}, d.view)
    setView(panView(d.view, -dx * scale, -dy * scale))
  }
  const onPointerUp = () => { drag.current = null }
  // a drag must not also count as a click on what it started on
  const onClickCapture = (e) => { if (moved.current) { e.stopPropagation(); moved.current = false } }

  return {
    view,
    svg,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerLeave: onPointerUp, onClickCapture, onDoubleClick: () => setView(FULL) },
    ...zoomActions(setView),
  }
}

/** The + / − / Fit buttons' actions on a view setter (also used by OrbitTools, apart from the chart). */
export function zoomActions(setView) {
  return {
    zoomIn: () => setView(zoomInStep),
    zoomOut: () => setView(zoomOutStep), // below 1×: 0.75, 0.5, 0.3 (zoom.js OUT_LEVELS)
    fit: () => setView(FULL),
  }
}
